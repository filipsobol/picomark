import { LOW_LINE, TILDE } from '../common/chars.ts';
import { DELETE, EMPHASIS, STRONG } from '../common/kinds.ts';
import { CLOSE, MAX_TILDE_RUN, OPEN } from './inline-scan.ts';

const UNDERSCORE_BOTTOM = 6;
const CAN_OPEN_BOTTOM = 3;
const TILDE_BOTTOM = 12;
const BOTTOM_COUNT = TILDE_BOTTOM + MAX_TILDE_RUN;

const TRIM_SLOTS = 1 << 16;

// The fields of slots, delimiters, brackets and matches that hold no strings. Every `Inline` shares them, as only one
// scans at a time, so they grow once and not per document. String fields stay per instance, so that they don't keep
// the last document alive.
export const shared = {
	previous: [] as number[],
	next: [] as number[],
	slotKind: [] as number[],
	from: [] as number[],
	to: [] as number[],
	nodeKind: [] as number[],
	nodeFlags: [] as number[],
	lastOpen: [] as number[],
	closeCount: [] as number[],
	matchKind: [] as number[],
	matchStart: [] as number[],
	matchEnd: [] as number[],
	matchOlder: [] as number[],
	marker: [] as number[],
	flags: [] as number[],
	original: [] as number[],
	remaining: [] as number[],
	openUsed: [] as number[],
	closeUsed: [] as number[],
	delimiterSlot: [] as number[],
	delimiterOf: [] as number[],
	bracketStart: [] as number[],
	bracketSlot: [] as number[],
	bracketBottom: [] as number[],
	bracketImage: [] as boolean[],
};

// Shrinks the shared arrays back to `TRIM_SLOTS` once a paragraph has grown them past it, so that one huge paragraph
// doesn't stay in memory. Emptying them instead would lose the reuse for paragraphs just past the limit. After a scan
// that throws, the next paragraph trims them.
export function trimShared(): void {
	if (shared.slotKind.length <= TRIM_SLOTS && shared.matchKind.length <= TRIM_SLOTS) {
		return;
	}

	for (const array of Object.values(shared)) {
		if (array.length > TRIM_SLOTS) {
			array.length = TRIM_SLOTS;
		}
	}
}

const {
	marker: runMarker,
	flags: runFlags,
	original,
	remaining,
	openUsed,
	closeUsed,
	delimiterSlot,
	previous,
	next,
	from,
	to,
	lastOpen,
	closeCount,
	matchKind,
	matchStart,
	matchEnd,
	matchOlder,
} = shared;

export class Delimiters {
	readonly openUsed: number[] = openUsed;
	readonly closeUsed: number[] = closeUsed;
	// The runs that can still pair, as a linked list in `previous` and `next`; id 0 is the head.
	tail = 0;
	count = 0;
	private readonly bottoms = new Array<number>(BOTTOM_COUNT).fill(0);
	private matches = 0;

	reset(): void {
		this.count = this.matches = 0;
		this.tail = next[0] = 0;
	}

	push(marker: number, size: number, flags: number, slot: number): number {
		const id = ++this.count;

		runMarker[id] = marker;
		runFlags[id] = flags;
		original[id] = remaining[id] = size;
		openUsed[id] = closeUsed[id] = 0;
		delimiterSlot[id] = slot;
		previous[id] = this.tail;
		next[id] = 0;
		next[this.tail] = id;
		this.tail = id;

		return id;
	}

	drop(slot: number): void {
		while (this.tail !== 0 && delimiterSlot[this.tail] >= slot) {
			this.remove(this.tail);
		}
	}

	private remove(id: number): void {
		const before = previous[id];
		const after = next[id];

		next[before] = after;

		if (after !== 0) {
			previous[after] = before;
		} else {
			this.tail = before;
		}
	}

	resolve(bottom: number): void {
		let closer = next[bottom];

		if (closer === 0) {
			return;
		}

		// A failed search rules out earlier openers for this marker, role, and residue.
		this.bottoms.fill(bottom);

		while (closer !== 0) {
			const closerFlags = runFlags[closer];

			if (!(closerFlags & CLOSE)) {
				closer = next[closer];
				continue;
			}

			const key = bottomKey(runMarker[closer], closerFlags, original[closer]);
			const limit = this.bottoms[key];
			const opener = this.opener(closer, limit);

			if (opener <= limit) {
				this.bottoms[key] = previous[closer];

				const after = next[closer];

				if (!(closerFlags & OPEN)) {
					this.remove(closer);
				}

				closer = after;
				continue;
			}

			next[opener] = closer;
			previous[closer] = opener;
			closer = this.match(opener, closer);
		}

		next[bottom] = 0;
		this.tail = bottom;
	}

	// The nearest opener after `limit` that the closer `closer` pairs with, or one at or before `limit`.
	private opener(closer: number, limit: number): number {
		const marker = runMarker[closer];
		const length = original[closer];
		const closerOpens = runFlags[closer] & OPEN;
		let opener = previous[closer];

		while (opener > limit) {
			const openerFlags = runFlags[opener];

			// Like remark, tildes pair only with tildes of the same length, and the rule of three doesn't apply to them.
			if (
				runMarker[opener] === marker &&
				openerFlags & OPEN &&
				(marker === TILDE
					? original[opener] === length
					: !(openerFlags & CLOSE || closerOpens) ||
						(original[opener] + length) % 3 !== 0 ||
						length % 3 === 0)
			) {
				break;
			}

			opener = previous[opener];
		}

		return opener;
	}

	private match(opener: number, closer: number): number {
		const tilde = runMarker[closer] === TILDE;
		const openSlot = delimiterSlot[opener];
		const closeSlot = delimiterSlot[closer];
		const strong = remaining[opener] >= 2 && remaining[closer] >= 2;
		const emphasisUsed = strong ? 2 : 1;
		const emphasisKind = strong ? STRONG : EMPHASIS;
		const used = tilde ? original[closer] : emphasisUsed;
		const leftOpen = (remaining[opener] -= used);
		const leftClose = (remaining[closer] -= used);

		openUsed[opener] += used;
		closeUsed[closer] += used;

		// Later matches are outer ones: `finish` opens them in reverse, and they close last.
		const m = ++this.matches;

		matchKind[m] = tilde ? DELETE : emphasisKind;
		matchStart[m] = to[openSlot] - openUsed[opener];
		matchEnd[m] = from[closeSlot] + closeUsed[closer];
		matchOlder[m] = lastOpen[openSlot];
		lastOpen[openSlot] = m;
		closeCount[closeSlot]++;

		if (leftOpen === 0) {
			this.remove(opener);
		}

		if (leftClose !== 0) {
			return closer;
		}

		const after = next[closer];

		this.remove(closer);

		return after;
	}
}

function bottomKey(marker: number, flags: number, length: number): number {
	return marker === TILDE
		? TILDE_BOTTOM + length - 1
		: (marker === LOW_LINE ? UNDERSCORE_BOTTOM : 0) + (flags & OPEN ? CAN_OPEN_BOTTOM : 0) + (length % 3);
}
