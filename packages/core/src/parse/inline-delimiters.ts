import { LOW_LINE, TILDE } from '../common/chars.ts';
import { DELETE, EMPHASIS, STRONG } from '../common/kinds.ts';
import { CLOSE, MAX_TILDE_RUN, OPEN } from './inline-scan.ts';

const UNDERSCORE_BOTTOM = 6;
const CAN_OPEN_BOTTOM = 3;
const TILDE_BOTTOM = 12;
const BOTTOM_COUNT = TILDE_BOTTOM + MAX_TILDE_RUN;

const TRIM_SLOTS = 1 << 16;

// State of the one scan that runs at a time, in module constants so that it's reused across paragraphs and calls. Strings
// live in `Inline` instead, so that the last document isn't kept alive.

// Slots. `slotFrom` and `slotTo` of a delimiter run move inward as emphasis takes its delimiters, so what's left is text.
export const slotKind: number[] = [];
export const slotFrom: number[] = [];
export const slotTo: number[] = [];
export const nodeKind: number[] = [];
export const nodeFlags: number[] = [];
// Emphasis around slots, as matches from 1: the latest one that opens after a slot, linked to earlier ones by
// `matchOlder`, and how many close before one.
export const lastOpen: number[] = [];
export const closeCount: number[] = [];

// Matches: the emphasis kind, its start (before the opening delimiters) and end (after the closing ones).
export const matchKind: number[] = [];
export const matchStart: number[] = [];
export const matchEnd: number[] = [];
export const matchOlder: number[] = [];

// Open brackets: their slot, and the last delimiter run before them.
export const bracketSlot: number[] = [];
export const bracketBottom: number[] = [];

// Delimiter runs. `runLength` stays the original length, which the rule of three needs.
const runMarker: number[] = [];
const runFlags: number[] = [];
const runLength: number[] = [];
const runSlot: number[] = [];
const previous: number[] = [];
const next: number[] = [];

// Shrinks the arrays back to `TRIM_SLOTS` once a paragraph has grown them past it, so that one huge paragraph doesn't stay
// in memory. Emptying them instead would lose the reuse for paragraphs just past the limit. After a scan that throws, the
// next paragraph trims them.
export function trimShared(): void {
	if (slotKind.length <= TRIM_SLOTS && matchKind.length <= TRIM_SLOTS) {
		return;
	}

	for (const array of [
		slotKind,
		slotFrom,
		slotTo,
		nodeKind,
		nodeFlags,
		lastOpen,
		closeCount,
		matchKind,
		matchStart,
		matchEnd,
		matchOlder,
		bracketSlot,
		bracketBottom,
		runMarker,
		runFlags,
		runLength,
		runSlot,
		previous,
		next,
	]) {
		if (array.length > TRIM_SLOTS) {
			array.length = TRIM_SLOTS;
		}
	}
}

// The runs that can still pair, as a linked list in `previous` and `next`; id 0 is the head.
export let lastDelimiter = 0;

let count = 0;
let matches = 0;
const bottoms: Int32Array = /* @__PURE__ */ new Int32Array(BOTTOM_COUNT);

export function resetDelimiters(): void {
	count = matches = 0;
	lastDelimiter = next[0] = 0;
}

export function pushDelimiter(marker: number, size: number, flags: number, slot: number): void {
	const id = ++count;

	runMarker[id] = marker;
	runFlags[id] = flags;
	runLength[id] = size;
	runSlot[id] = slot;
	previous[id] = lastDelimiter;
	next[id] = 0;
	next[lastDelimiter] = id;
	lastDelimiter = id;
}

export function dropDelimiters(slot: number): void {
	while (lastDelimiter !== 0 && runSlot[lastDelimiter] >= slot) {
		remove(lastDelimiter);
	}
}

function remove(id: number): void {
	const before = previous[id];
	const after = next[id];

	next[before] = after;

	if (after !== 0) {
		previous[after] = before;
	} else {
		lastDelimiter = before;
	}
}

export function resolveDelimiters(bottom: number): void {
	let closer = next[bottom];

	if (closer === 0) {
		return;
	}

	// A failed search rules out earlier openers for this marker, role, and residue.
	bottoms.fill(bottom);

	while (closer !== 0) {
		const closerFlags = runFlags[closer];

		if (!(closerFlags & CLOSE)) {
			closer = next[closer];
			continue;
		}

		const key = bottomKey(runMarker[closer], closerFlags, runLength[closer]);
		const limit = bottoms[key];
		const opener = openerOf(closer, limit);

		if (opener <= limit) {
			bottoms[key] = previous[closer];

			const after = next[closer];

			if (!(closerFlags & OPEN)) {
				remove(closer);
			}

			closer = after;
			continue;
		}

		next[opener] = closer;
		previous[closer] = opener;
		closer = match(opener, closer);
	}

	next[bottom] = 0;
	lastDelimiter = bottom;
}

// The nearest opener after `limit` that the closer `closer` pairs with, or one at or before `limit`.
function openerOf(closer: number, limit: number): number {
	const marker = runMarker[closer];
	const length = runLength[closer];
	const closerOpens = runFlags[closer] & OPEN;
	let opener = previous[closer];

	while (opener > limit) {
		const openerFlags = runFlags[opener];

		// Like remark, tildes pair only with tildes of the same length, and the rule of three doesn't apply to them.
		if (
			runMarker[opener] === marker &&
			openerFlags & OPEN &&
			(marker === TILDE
				? runLength[opener] === length
				: !(openerFlags & CLOSE || closerOpens) || (runLength[opener] + length) % 3 !== 0 || length % 3 === 0)
		) {
			break;
		}

		opener = previous[opener];
	}

	return opener;
}

function match(opener: number, closer: number): number {
	const tilde = runMarker[closer] === TILDE;
	const openSlot = runSlot[opener];
	const closeSlot = runSlot[closer];
	const strong = slotTo[openSlot] - slotFrom[openSlot] >= 2 && slotTo[closeSlot] - slotFrom[closeSlot] >= 2;
	const emphasisUsed = strong ? 2 : 1;
	const emphasisKind = strong ? STRONG : EMPHASIS;
	const used = tilde ? runLength[closer] : emphasisUsed;

	// Later matches are outer ones: `finish` opens them in reverse, and they close last.
	const m = ++matches;

	matchKind[m] = tilde ? DELETE : emphasisKind;
	matchStart[m] = slotTo[openSlot] -= used;
	matchEnd[m] = slotFrom[closeSlot] += used;
	matchOlder[m] = lastOpen[openSlot];
	lastOpen[openSlot] = m;
	closeCount[closeSlot]++;

	if (slotFrom[openSlot] === slotTo[openSlot]) {
		remove(opener);
	}

	if (slotFrom[closeSlot] !== slotTo[closeSlot]) {
		return closer;
	}

	const after = next[closer];

	remove(closer);

	return after;
}

function bottomKey(marker: number, flags: number, length: number): number {
	return marker === TILDE
		? TILDE_BOTTOM + length - 1
		: (marker === LOW_LINE ? UNDERSCORE_BOTTOM : 0) + (flags & OPEN ? CAN_OPEN_BOTTOM : 0) + (length % 3);
}
