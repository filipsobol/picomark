import {
	ASCII_SIZE,
	HIGH_SURROGATE_END,
	HIGH_SURROGATE_START,
	LOW_LINE,
	LOW_SURROGATE_END,
	LOW_SURROGATE_START,
	SPACE,
	TILDE,
} from '../common/chars.ts';
import { INLINE_MATH } from '../common/kinds.ts';
import { isPunctuation, unicodePunctuation, whitespace } from '../syntax/shared.ts';
import type { Reference } from '../syntax/link.ts';
import type { Blocks } from './block.ts';

const SPECIALS = new Map<string, RegExp>();

// What the scanner stops at in the inline content of `blocks`. GFM adds strikethrough and what anchors literal autolinks:
// `www.`, `://` and `@`. V8 scans for the first two slower than for single characters, but stopping at every `.` and `:`
// costs more. They and `![`, the only place where `!` matters, are in inline content only where the source has them: they
// have no line break, and what's stripped from the source (container prefixes) only precedes lines. A line feed matters
// only with the `breaks` option or after a space or tab, as paragraph lines don't start with one. Most documents lack
// some, and each stop costs.
export function specialFor(blocks: Blocks): RegExp {
	const { gfm, source } = blocks;
	const images = source.includes('![');
	const pattern =
		'[\\0"&*<>[\\\\\\]_`' +
		(blocks.lineSpace || blocks.breaks ? '\\n' : '') +
		(gfm ? '~@' : '') +
		(blocks.syntax?.[INLINE_MATH] ? '$' : '') +
		(images ? '!' : '') +
		']' +
		(gfm && /www\.|:\/\//.test(source) ? '|www\\.|:(?=//)' : '');
	let special = SPECIALS.get(pattern);

	if (special === undefined) {
		special = new RegExp(pattern, 'g');
		SPECIALS.set(pattern, special);
	}

	return special;
}

export const RUN = 0;
export const VALUE = 1;
export const DELIMITER = 2;
export const LEAF = 3;
export const OPEN_NODE = 4;
export const CLOSE_NODE = 5;
export const OPEN = 1;
export const CLOSE = 2;
export const MAX_TILDE_RUN = 2;

export function punctuation(code: number): boolean {
	if (code < ASCII_SIZE) {
		// NUL stands for U+FFFD, which is a symbol.
		return code === 0 || isPunctuation(code);
	}

	return unicodePunctuation(code);
}

// The code point before `start`, or a space at the start of the text. Reading out of bounds deoptimizes.
export function codePointBefore(text: string, start: number): number {
	if (start === 0) {
		return SPACE;
	}

	const last = text.charCodeAt(start - 1);

	if (last < LOW_SURROGATE_START || last > LOW_SURROGATE_END || start === 1) {
		return last;
	}

	const lead = text.charCodeAt(start - 2);

	return lead >= HIGH_SURROGATE_START && lead <= HIGH_SURROGATE_END ? text.codePointAt(start - 2)! : last;
}

// Whether a run flanks toward the side whose character is `side…`, as CommonMark's left-flanking rule has it for the
// character after a run.
function flanks(sideSpace: boolean, sidePunct: boolean, otherSpace: boolean, otherPunct: boolean): boolean {
	return !sideSpace && (!sidePunct || otherSpace || otherPunct);
}

export function delimiterFlags(text: string, start: number, end: number, code: number, gfm: boolean): number {
	if (code === TILDE && end - start > MAX_TILDE_RUN) {
		return 0;
	}

	const before = codePointBefore(text, start);
	const after = end < text.length ? text.codePointAt(end)! : SPACE;
	const beforeSpace = whitespace(before);
	const afterSpace = whitespace(after);
	const beforePunct = punctuation(before);
	const afterPunct = punctuation(after);
	// Like remark, `*` and `_` can always open before a `~` and close after one.
	const nextToTilde = gfm && code !== TILDE;
	const left = (nextToTilde && after === TILDE) || flanks(afterSpace, afterPunct, beforeSpace, beforePunct);
	const right = (nextToTilde && before === TILDE) || flanks(beforeSpace, beforePunct, afterSpace, afterPunct);

	if (code !== LOW_LINE) {
		return (left ? OPEN : 0) | (right ? CLOSE : 0);
	}

	// A `_` run flanking both sides opens only after punctuation and closes only before it.
	return (left && (!right || beforePunct) ? OPEN : 0) | (right && (!left || afterPunct) ? CLOSE : 0);
}

export class InlineScan {
	readonly gfm: boolean;
	readonly refs: Map<string, Reference>;
	literalStop = 0;
	// Set by `scanCodeSpan`: the content of the code span, or `undefined` if nothing closes it.
	code: string | undefined;
	// Set by `resolveLink`: the end of the link, and for references the raw label and the type
	// (0 shortcut, 1 collapsed, 2 full). `label` is null for inline links.
	linkEnd = 0;
	label: string | null = null;
	referenceType = 0;
	// The last offset of each length of backtick and dollar runs, as `$2`, from the first failed code span or math on.
	runs: Map<string, number> | undefined;
	// Bits of the `HTML_END` terminators known to be missing from the rest of the text.
	missingHtmlEnd = 0;

	constructor(gfm: boolean, refs: Map<string, Reference>) {
		this.gfm = gfm;
		this.refs = refs;
	}

	reset(): void {
		this.runs = undefined;
		this.missingHtmlEnd = 0;
	}
}
