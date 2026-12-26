import {
	AMPERSAND,
	ASTERISK,
	CIRCUMFLEX_ACCENT,
	COLON,
	COMMERCIAL_AT,
	DOLLAR_SIGN,
	EXCLAMATION_MARK,
	FULL_STOP,
	GRAVE_ACCENT,
	LEFT_SQUARE_BRACKET,
	LESS_THAN_SIGN,
	LINE_FEED,
	LOW_LINE,
	REVERSE_SOLIDUS,
	RIGHT_SQUARE_BRACKET,
	SPACE,
	TILDE,
} from '../common/chars.ts';
import { LINK, IMAGE, LINK_REF, IMAGE_REF, BREAK, INLINE_CODE, INLINE_MATH } from '../common/kinds.ts';
import { parseLiteralAutolink } from '../syntax/autolink-literal.ts';
import { parseAutolink } from '../syntax/autolink.ts';
import { entity } from '../syntax/character-reference.ts';
import { parseCodeSpan } from '../syntax/code-span.ts';
import { resolveEmailLiterals } from '../syntax/email-literal.ts';
import { parseFootnoteReference } from '../syntax/footnote.ts';
import { resolveLink } from '../syntax/link.ts';
import { parseRawHtml } from '../syntax/raw-html.ts';
import { isPunctuation, isSpace, matchEnd, skipRun, skipSpace } from '../syntax/shared.ts';
import {
	bracketBottom,
	bracketSlot,
	closeCount,
	lastOpen,
	nodeFlags,
	nodeKind,
	pushDelimiter,
	resetDelimiters,
	resolveDelimiters,
	slotFrom,
	slotKind,
	slotTo,
	lastDelimiter,
} from './inline-delimiters.ts';
import {
	delimiterFlags,
	specialFor,
	CLOSE,
	CLOSE_NODE,
	DELIMITER,
	LEAF,
	OPEN,
	OPEN_NODE,
	RUN,
	VALUE,
} from './inline-scan.ts';
import type { SyntaxHooks } from '../common/syntax.ts';
import type { Reference } from '../syntax/link.ts';
import type { Tree } from '../tree/arena.ts';
import type { Blocks } from './block.ts';

// Matches pairs of brackets that a URL can contain, such as `[0]`, but not one around another URL. Matches other brackets
// one by one.
const URL_BRACKETS = /\[(?![^\s<[\]]*(?:www\.|:\/\/))[^\s<[\]]*\]|[[\]]/g;

/**
 * Scans inline content into slots in source order; resolving emphasis and links only annotates slots. `InlineBuilder`
 * turns them into tree nodes, and `InlineRenderer`, without a tree, into HTML.
 */
export class Inline {
	// Cleared once nothing more goes into the tree (see `InlineBuilder.direct`).
	tree: Tree | undefined;
	readonly footnotes: Map<string, number>;
	readonly syntax: SyntaxHooks | undefined;
	readonly #breaks: boolean;
	readonly special: RegExp;
	readonly gfm: boolean;
	readonly refs: Map<string, Reference>;
	// Set by `scanCodeSpan`: the content of the code span, or `undefined` if nothing closes it.
	code: string | undefined = undefined;
	// Set by `resolveLink`: the end of the link, and for references the raw label and the type
	// (0 shortcut, 1 collapsed, 2 full). `linkLabel` is null for inline links.
	linkEnd = 0;
	linkLabel: string | null = null;
	referenceType = 0;
	// The last offset of each length of backtick and dollar runs, as `$2`, from the first failed code span or math on.
	runs: Map<string, number> | undefined = undefined;
	// Bits of the `HTML_END` terminators known to be missing from the rest of the text.
	missingHtmlEnd = 0;

	// The string fields of slots; inline-delimiters.ts has the others.
	readonly value: string[] = [];
	// The URLs and titles of links and images, or null for references in a tree.
	readonly links: (Reference | null)[] = [];
	readonly label: (string | null)[] = [];
	slots = 0;

	bracketCount = 0;
	// Offset of the first URL skipped inside brackets that aren't a link, or 0. A second scan links it and later ones.
	skipped = 0;
	// What the second scan reads URLs in brackets from (see `maskText`). Empty in the first scan.
	masked = '';
	#lastBracket = -1;
	#lastLink = -1;
	// Opening slots of email literals inside brackets, unlinked when a bracket around them becomes a link.
	readonly #bracketLiterals: number[] = [];
	readonly emails: number[] = [];
	// Slots of soft breaks (the `breaks` option), which are text again when a bracket around them becomes an image.
	readonly #softBreaks: number[] = [];

	constructor(blocks: Blocks, tree?: Tree) {
		this.tree = tree;
		this.footnotes = blocks.footnotes;
		this.syntax = blocks.syntax;
		this.#breaks = blocks.breaks;
		this.special = specialFor(blocks);
		this.gfm = blocks.gfm;
		this.refs = blocks.refs;
	}

	// Forgets what searches of the last text found.
	startText(): void {
		this.runs = undefined;
		this.missingHtmlEnd = 0;
	}

	#reset(): void {
		this.slots = this.bracketCount = this.skipped = 0;
		this.#lastBracket = this.#lastLink = -1;

		// Setting `length` takes a slow path even on an empty array, and this runs once per inline run.
		if (this.#bracketLiterals.length !== 0) {
			this.#bracketLiterals.length = 0;
		}

		if (this.emails.length !== 0) {
			this.emails.length = 0;
		}

		if (this.#softBreaks.length !== 0) {
			this.#softBreaks.length = 0;
		}

		this.startText();
		resetDelimiters();
	}

	// The HTML renderer may have written a prefix already. Resume at the match it found, with text pending from `from`.
	collect(text: string, from: number = skipSpace(text, 0), first: number = matchEnd(this.special, text, from)): void {
		this.#reset();

		const end = text.length;
		let begin = from;
		let i: number;

		for (let next = first; next > 0; next = matchEnd(this.special, text, i)) {
			i = next - 1;

			const code = text.charCodeAt(i);

			// Only GFM stops at the literal autolink anchors: the `.` of `www.`, the `:` of `://` and `@`.
			// They and line endings can stay part of the text before them.
			if (code === FULL_STOP || code === COLON || code === COMMERCIAL_AT || code === LINE_FEED) {
				const stop =
					code === LINE_FEED
						? this.#lineEnding(text, begin, i)
						: parseLiteralAutolink(this, text, i, begin, code);

				if (stop === -1) {
					i++;
				} else {
					i = begin = stop;
				}

				continue;
			}

			if (code === ASTERISK || code === LOW_LINE || code === TILDE) {
				const start = i;

				i = skipRun(text, start);

				if (this.delimiterRun(text, begin, start, i, code)) {
					begin = i;
				}

				continue;
			}

			if (i > begin) {
				this.slot(RUN, begin, i);
			}

			switch (code) {
				case EXCLAMATION_MARK:
				case LEFT_SQUARE_BRACKET:
					i = this.#openBracket(text, i, code);
					break;
				case RIGHT_SQUARE_BRACKET:
					i = this.#closeBracket(text, i);
					break;
				case GRAVE_ACCENT:
					i = parseCodeSpan(this, text, i, INLINE_CODE);
					break;
				default:
					i = this.#rare(text, i, code);
			}

			begin = i;
		}

		if (begin < end) {
			this.slot(RUN, begin, end);
		}

		resolveDelimiters(0);

		if (this.emails.length !== 0) {
			resolveEmailLiterals(this, text);
		}

		if (this.skipped !== 0) {
			this.masked = maskText(text, this.slots);
			this.collect(text, from);
			this.masked = '';
		}
	}

	delimiterRun(text: string, begin: number, start: number, end: number, code: number): boolean {
		let flags = delimiterFlags(text, start, end, code, this.gfm);

		if (flags === 0) {
			return false;
		}

		if (this.syntax?.emphasis?.both(code, text, text, start, end)) {
			flags = OPEN | CLOSE;
		}

		if (start > begin) {
			this.slot(RUN, begin, start);
		}

		pushDelimiter(code, end - start, flags, this.slot(DELIMITER, start, end));

		return true;
	}

	// Returns where scanning goes on, or -1 if the line ending at `i` stays in the pending text. With spaces around it, or
	// with `breaks`, it gets a slot of its own.
	#lineEnding(text: string, begin: number, i: number): number {
		if (!this.#breaks && !isSpace(text.charCodeAt(i - 1)) && !isSpace(text.charCodeAt(i + 1))) {
			return -1;
		}

		let cut = i;

		while (cut > begin && isSpace(text.charCodeAt(cut - 1))) {
			cut--;
		}

		if (cut > begin) {
			this.slot(RUN, begin, cut);
		}

		if (text.charCodeAt(i - 1) === SPACE && text.charCodeAt(i - 2) === SPACE) {
			this.leaf(BREAK, cut, i + 1, '');
		} else if (this.#breaks) {
			this.#softBreaks.push(this.slots);
			this.leaf(BREAK, i, i + 1, '');
		} else {
			this.slot(RUN, i, i + 1);
		}

		return skipSpace(text, i + 1);
	}

	#openBracket(text: string, i: number, code: number): number {
		const image = code === EXCLAMATION_MARK;

		if (image && (i + 1 === text.length || text.charCodeAt(i + 1) !== LEFT_SQUARE_BRACKET)) {
			this.slot(RUN, i, i + 1);

			return i + 1;
		}

		const start = image ? i + 1 : i;

		if (this.footnotes.size !== 0 && text.charCodeAt(start + 1) === CIRCUMFLEX_ACCENT) {
			const stop = parseFootnoteReference(this, text, i, start);

			if (stop !== -1) {
				return stop;
			}
		}

		const b = this.bracketCount++;

		this.#lastBracket = start;
		bracketBottom[b] = lastDelimiter;

		const slot = (bracketSlot[b] = this.slot(RUN, i, start + 1));

		// Brackets close in reverse order. Writing the fields of a link now keeps the arrays dense (see `slot`).
		this.value[slot] = '';
		this.links[slot] = this.label[slot] = null;

		return start + 1;
	}

	// The characters that `collect` stops at less often, behind one call site that its common characters keep fed, so that
	// the first use of one deoptimizes this function and not `collect`.
	#rare(text: string, i: number, code: number): number {
		switch (code) {
			case DOLLAR_SIGN:
				// The scanner stops here only with math syntax.
				return parseCodeSpan(this, text, i, INLINE_MATH);
			case AMPERSAND: {
				const found = entity(text, i);

				if (found) {
					this.#text(i, found.end, found.value);

					return found.end;
				}

				break;
			}
			case LESS_THAN_SIGN: {
				let end = parseAutolink(this, text, i);

				if (end === -1) {
					end = parseRawHtml(this, text, i);
				}

				if (end !== -1) {
					return end;
				}

				break;
			}
			case REVERSE_SOLIDUS: {
				const next = text.charCodeAt(i + 1);

				if (next === LINE_FEED) {
					this.leaf(BREAK, i, i + 2, '');

					return skipSpace(text, i + 2);
				}

				if (!isPunctuation(next)) {
					this.slot(RUN, i, i + 1);

					return i + 1;
				}

				this.#text(i, i + 2, text[i + 1]);

				return i + 2;
			}
		}

		// `"`, `>`, or an `&` or `<` that starts nothing.
		this.#text(i, i + 1, text[i]);

		return i + 1;
	}

	pushLiteral(url: string, value: string, from: number, stop: number): number {
		if (this.bracketCount !== 0) {
			this.#bracketLiterals.push(this.slots);
		}

		return this.autolink(url, value, from, stop, 0);
	}

	slot(kind: number, from: number, to: number): number {
		const slot = this.slots++;

		slotKind[slot] = kind;
		slotFrom[slot] = from;
		slotTo[slot] = to;
		lastOpen[slot] = closeCount[slot] = 0;

		// Fields that only some slots use are first written here, which keeps the shared arrays dense: a first write far
		// past the end of an array makes V8 switch it to slow dictionary storage, which would then stay.
		if (slot === nodeKind.length) {
			nodeKind[slot] = nodeFlags[slot] = 0;
		}

		return slot;
	}

	#text(from: number, to: number, value: string): void {
		this.value[this.slot(VALUE, from, to)] = value;
	}

	leaf(kind: number, from: number, to: number, value: string): number {
		const slot = this.slot(LEAF, from, to);

		nodeKind[slot] = kind;
		this.value[slot] = value;
		this.label[slot] = null;

		return slot;
	}

	autolink(destination: string, value: string, from: number, to: number, inset: number): number {
		const open = this.slot(OPEN_NODE, from, to);

		nodeKind[open] = LINK;
		this.links[open] = { destination, title: null };
		this.label[open] = null;
		nodeFlags[open] = 0;
		this.#text(from + inset, to - inset, value);
		this.slot(CLOSE_NODE, to, to);

		return open;
	}

	#closeBracket(text: string, close: number): number {
		const next = this.bracketCount === 0 ? -1 : this.#link(text, close);

		if (next !== -1) {
			return next;
		}

		this.slot(RUN, close, close + 1);

		return close + 1;
	}

	#link(text: string, close: number): number {
		const b = --this.bracketCount;
		const slot = bracketSlot[b];
		const start = slotTo[slot] - 1;
		const image = start !== slotFrom[slot];

		if (!image && start <= this.#lastLink) {
			return -1;
		}

		const ref = resolveLink(this, text, start, close, this.#lastBracket === start);

		if (!ref) {
			return -1;
		}

		resolveDelimiters(bracketBottom[b]);

		// Without a tree, references are resolved here.
		const direct = this.linkLabel === null || this.tree === undefined;
		const next = this.linkEnd;

		slotKind[slot] = OPEN_NODE;
		nodeKind[slot] = linkKind(image, !direct);
		this.links[slot] = direct ? ref : null;
		this.label[slot] = this.linkLabel;
		nodeFlags[slot] = direct ? 0 : this.referenceType;
		slotTo[slot] = next;

		if (this.skipped > start) {
			this.skipped = 0;
		}

		if (image) {
			const breaks = this.#softBreaks;

			while (breaks.length !== 0 && breaks[breaks.length - 1] > slot) {
				slotKind[breaks.pop()!] = RUN;
			}
		} else {
			this.#lastLink = close;

			const literals = this.#bracketLiterals;

			while (literals.length !== 0 && literals[literals.length - 1] > slot) {
				this.unlink(literals.pop()!);
			}
		}

		this.slot(CLOSE_NODE, next, next);

		return next;
	}

	// The text slot keeps its value, which may have decoded characters (see `parseEmailLiteral`).
	unlink(open: number): void {
		slotKind[open] = slotKind[open + 2] = RUN;
		slotTo[open] = slotFrom[open];
	}
}

function linkKind(image: boolean, reference: boolean): number {
	if (reference) {
		return image ? IMAGE_REF : LINK_REF;
	}

	return image ? IMAGE : LINK;
}

// Replaces what a URL in brackets can't contain with spaces: links, images, code and other leaves, escapes, and brackets
// except for simple pairs. No slot has the characters of matched emphasis, so they become spaces too.
function maskText(text: string, slots: number): string {
	let masked = '';

	for (let slot = 0; slot < slots; slot++) {
		const from = slotFrom[slot];
		const to = slotTo[slot];

		// Slots inside a link or image are already masked with it.
		if (from >= masked.length) {
			const ends = slotKind[slot] === LEAF || (slotKind[slot] !== RUN && /[\\[!]/.test(text[from]));

			masked = ends ? masked.padEnd(to) : masked.padEnd(from) + text.slice(from, to);
		}
	}

	return masked.replace(URL_BRACKETS, (run) => (run.length === 1 ? ' ' : run));
}
