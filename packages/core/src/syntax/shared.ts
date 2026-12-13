// Construct modules take `Blocks`, `Inline`, `InlineRenderer` or `HtmlRenderer` as their first parameter. They may
// import values from the core modules only for use inside function bodies, which keeps those runtime import cycles
// safe, as nothing is read while the modules load.

import {
	AMPERSAND,
	ASCII_SIZE,
	CARRIAGE_RETURN,
	DELETE_CHARACTER,
	DIGIT_NINE,
	DIGIT_ZERO,
	EN_QUAD,
	FORM_FEED,
	GREATER_THAN_SIGN,
	HAIR_SPACE,
	HYPHEN,
	HYPHENATION_POINT,
	IDEOGRAPHIC_SPACE,
	LATIN_SMALL_LETTER_A,
	LATIN_SMALL_LETTER_Z,
	LESS_THAN_SIGN,
	LINE_FEED,
	LOWERCASE_BIT,
	MEDIUM_MATHEMATICAL_SPACE,
	NARROW_NO_BREAK_SPACE,
	NO_BREAK_SPACE,
	OGHAM_SPACE_MARK,
	QUOTATION_MARK,
	REVERSE_SOLIDUS,
	SPACE,
	TAB,
	ZERO_WIDTH_NO_BREAK_SPACE,
} from '../common/chars.ts';

export const MAX_HEADING_LEVEL = 6;
export const MAX_ORDERED_DIGITS = 9;
export const MIN_RULE_MARKERS = 3;
export const MIN_FENCE_LENGTH = 3;
export const MIN_MATH_FENCE_LENGTH = 2;
export const TAB_WIDTH = 4;

// Like micromark, a leading byte order mark isn't content and doesn't count toward offsets.
export function withoutBom(source: string): string {
	return source.charCodeAt(0) === ZERO_WIDTH_NO_BREAK_SPACE ? source.slice(1) : source;
}

// The characters `escapeHtml` replaces. Its global `lastIndex` finds each one: a regex scan is several times faster
// than a loop over the characters on long text such as code. `CHANGED` in code-span.ts must include them.
const MARKUP = /[\0"&<>]/g;

export function isPunctuation(code: number): boolean {
	return code > SPACE && code < DELETE_CHARACTER && !alphanumeric(code);
}

// Non-ASCII punctuation and symbols, as delimiter runs and escapes see them.
const UNICODE_PUNCTUATION = /[\p{P}\p{S}]/u;

export function unicodePunctuation(code: number): boolean {
	// Dashes, curly quotes and the ellipsis are the most common, and the regex takes V8 0.2 ms to compile.
	return (code >= HYPHEN && code <= HYPHENATION_POINT) || UNICODE_PUNCTUATION.test(String.fromCodePoint(code));
}

export function isSpace(code: number): boolean {
	return code === SPACE || code === TAB;
}

export function isLineEnding(code: number): boolean {
	return code === LINE_FEED || code === CARRIAGE_RETURN;
}

export function asciiSpace(code: number): boolean {
	return code === SPACE || (code >= TAB && code <= CARRIAGE_RETURN);
}

// Like trim-lines: spaces and tabs around line endings go.
export function trimLines(value: string): string {
	const parts = value.split(/(\r\n|\r|\n)/);
	const last = parts.length - 1;

	return parts
		.map((part, i) => {
			if (i % 2) {
				return part;
			}

			const start = i === 0 ? 0 : skipSpace(part, 0);

			return part.slice(start, i === last ? part.length : trimEnd(part, start, part.length));
		})
		.join('');
}

export function letter(code: number): boolean {
	const lower = code | LOWERCASE_BIT;

	return lower >= LATIN_SMALL_LETTER_A && lower <= LATIN_SMALL_LETTER_Z;
}

export function digit(code: number): boolean {
	return code >= DIGIT_ZERO && code <= DIGIT_NINE;
}

export function alphanumeric(code: number): boolean {
	return letter(code) || digit(code);
}

// `cr` says whether the source has CRs; without them `indexOf` is much faster.
export function lineEnd(source: string, start: number, cr: boolean): number {
	if (!cr) {
		return source.indexOf('\n', start);
	}

	for (let pos = start; pos < source.length; pos++) {
		const code = source.charCodeAt(pos);

		if (code === LINE_FEED || code === CARRIAGE_RETURN) {
			return pos;
		}
	}

	return -1;
}

export function nextLineStart(source: string, pos: number): number {
	return source.charCodeAt(pos) === CARRIAGE_RETURN && source.charCodeAt(pos + 1) === LINE_FEED ? pos + 2 : pos + 1;
}

export function skipRun(text: string, start: number): number {
	const code = text.charCodeAt(start);
	let end = start + 1;

	// Reading past the end deoptimizes.
	while (end < text.length && text.charCodeAt(end) === code) {
		end++;
	}

	return end;
}

// The end of the match of `regex` at `start` (if it's sticky, or from `start` on if it's global), or -1.
export function matchEnd(regex: RegExp, text: string, start: number): number {
	regex.lastIndex = start;

	return regex.test(text) ? regex.lastIndex : -1;
}

export function skipSpace(text: string, i: number): number {
	let end = i;

	// Reading past the end deoptimizes.
	while (end < text.length && isSpace(text.charCodeAt(end))) {
		end++;
	}

	return end;
}

export function skipLineSpace(text: string, i: number): number {
	const end = skipSpace(text, i);

	return text.charCodeAt(end) === LINE_FEED ? skipSpace(text, end + 1) : end;
}

export function escapeHtml(text: string): string {
	MARKUP.lastIndex = 0;

	if (!MARKUP.test(text)) {
		return text;
	}

	let output = '';
	let start = 0;

	do {
		const i = MARKUP.lastIndex - 1;
		const code = text.charCodeAt(i);

		output += text.slice(start, i);

		switch (code) {
			case AMPERSAND:
				output += '&amp;';
				break;
			case LESS_THAN_SIGN:
				output += '&lt;';
				break;
			case GREATER_THAN_SIGN:
				output += '&gt;';
				break;
			case QUOTATION_MARK:
				output += '&quot;';
				break;
			default:
				output += '\uFFFD';
		}

		start = i + 1;
	} while (MARKUP.test(text));

	return output + text.slice(start);
}

export function whitespace(code: number): boolean {
	if (code < ASCII_SIZE) {
		return code === SPACE || code === TAB || code === LINE_FEED || code === FORM_FEED || code === CARRIAGE_RETURN;
	}

	return (
		code === NO_BREAK_SPACE ||
		code === OGHAM_SPACE_MARK ||
		(code >= EN_QUAD && code <= HAIR_SPACE) ||
		code === NARROW_NO_BREAK_SPACE ||
		code === MEDIUM_MATHEMATICAL_SPACE ||
		code === IDEOGRAPHIC_SPACE
	);
}

export function backslashesBefore(text: string, end: number): number {
	let start = end;

	while (text.charCodeAt(start - 1) === REVERSE_SOLIDUS) {
		start--;
	}

	return end - start;
}

export function trimEnd(text: string, start: number, end: number): number {
	let stop = end;

	while (stop > start && isSpace(text.charCodeAt(stop - 1))) {
		stop--;
	}

	return stop;
}

// Inline content without trailing whitespace, as the inline scanners take it; they skip leading whitespace themselves.
export function trimInline(text: string): string {
	const end = inlineEnd(text, 0, text.length);

	return end < text.length ? text.slice(0, end) : text;
}

export function inlineEnd(text: string, start: number, end: number): number {
	let stop = end;

	while (stop > start && (isSpace(text.charCodeAt(stop - 1)) || text.charCodeAt(stop - 1) === LINE_FEED)) {
		stop--;
	}

	return stop;
}

// `anchors`: pairs of inline text offset and the source offset it starts at, one pair per line.
export type Anchors = { anchors: number[] | null };

function anchorIndex(anchors: number[], offset: number): number {
	let low = 0;
	let high = anchors.length >> 1;

	while (high - low > 1) {
		const middle = (low + high) >>> 1;

		if (anchors[middle * 2] <= offset) {
			low = middle;
		} else {
			high = middle;
		}
	}

	return low * 2;
}

export function sourceOffset(block: Anchors, offset: number): number {
	const anchors = block.anchors!;
	const i = anchorIndex(anchors, offset);

	return anchors[i + 1] + offset - anchors[i];
}

export function spaces(value: string): string {
	return value.includes('\r') ? value.replaceAll(/\r\n?|\n/g, ' ') : value.replaceAll('\n', ' ');
}
