// Derived from mdast-util-to-markdown and mdast-util-gfm-table (MIT, © Titus Wormer); see LICENSE.
// Escaping for Markdown output: mdast-util-to-markdown's `unsafe` patterns and `safe`, plus the patterns of
// mdast-util-gfm and mdast-util-frontmatter. Patterns are data that each scope compiles into regexes.
import {
	ASCII_SIZE,
	ASTERISK,
	CARRIAGE_RETURN,
	LAST_BMP_CODE_POINT,
	LINE_FEED,
	LOW_LINE,
	REVERSE_SOLIDUS,
	SPACE,
	TAB,
	TILDE,
} from '../common/chars.ts';
import { DIRECTIVE, INLINE_MATH } from '../common/kinds.ts';
import { codePointBefore, punctuation } from '../parse/inline-scan.ts';
import { digit, isLineEnding, isPunctuation, whitespace } from '../syntax/shared.ts';
import type { SyntaxHooks } from '../common/syntax.ts';

// Constructs, as mdast-util-to-markdown names them on its stack. Bits of a mask of the active ones, so checking for one
// is a bit test rather than a search of the stack.
export const PHRASING = 1;
export const DESTINATION_LITERAL = 2;
export const DESTINATION_RAW = 4;
export const TITLE_QUOTE = 8;
export const TITLE_APOSTROPHE = 16;
export const LANG_GRAVE = 32;
export const LANG_TILDE = 64;
export const META_GRAVE = 128;
export const META_TILDE = 256;
export const HEADING_ATX = 512;
export const LABEL = 1024;
// The destination and title of a link or image.
export const RESOURCE = 2048;
export const TABLE_CELL = 4096;
export const DIRECTIVE_LABEL = 8192;

// `characters` are unsafe where `before` (after a line ending and white space, if `atBreak`) and `after`, as regex
// sources, match around them, inside any construct of the mask `inside` (-1 for everywhere) and none of `outside`.
type Pattern = { characters: string; atBreak: boolean; before: string; after: string; inside: number; outside: number };

const EOL = '[\\r\\n]';
const LF = '\\n';
const TITLE = TITLE_QUOTE | TITLE_APOSTROPHE;
const FULL_PHRASING_SPANS = DESTINATION_LITERAL | DESTINATION_RAW | TITLE;
const CODE_LANG = LANG_GRAVE | LANG_TILDE;
const CODE_INFO = CODE_LANG | META_GRAVE | META_TILDE;

/* @__NO_SIDE_EFFECTS__ */
function pattern(characters: string, options: Partial<Pattern>): Pattern {
	return { characters, atBreak: false, before: '', after: '', inside: -1, outside: 0, ...options };
}

const BASE = [
	pattern('\t ', { after: EOL, inside: PHRASING }),
	pattern('\t ', { before: EOL, inside: PHRASING | TITLE }),
	pattern('\t ', { inside: CODE_LANG }),
	pattern('\r\n', { inside: CODE_INFO | DESTINATION_LITERAL | HEADING_ATX }),
	pattern('\r', { inside: PHRASING | TITLE }),
	pattern('\n', { before: LF, inside: PHRASING }),
	pattern('\n', { after: EOL, inside: PHRASING }),
	pattern('!', { after: '\\[', inside: PHRASING, outside: FULL_PHRASING_SPANS }),
	pattern('"', { inside: TITLE_QUOTE }),
	pattern('#=>[_`~', { atBreak: true }),
	pattern('#', { inside: HEADING_ATX, after: '(?:[\\r\\n]|$)' }),
	pattern('&', {
		after: '[#A-Za-z]',
		inside: CODE_INFO | DESTINATION_LITERAL | DESTINATION_RAW | PHRASING | TITLE,
	}),
	pattern("'", { inside: TITLE_APOSTROPHE }),
	pattern('()', { inside: DESTINATION_RAW }),
	pattern('(', { before: '\\]', inside: PHRASING, outside: FULL_PHRASING_SPANS }),
	pattern(')', { atBreak: true, before: '\\d+' }),
	pattern('*', { atBreak: true, after: '[ \\t\\r\\n*]' }),
	pattern('*[_`', { inside: PHRASING, outside: FULL_PHRASING_SPANS }),
	pattern('+', { atBreak: true, after: '[ \\t\\r\\n]' }),
	pattern('-', { atBreak: true, after: '[ \\t\\r\\n-]' }),
	pattern('.', { atBreak: true, before: '\\d+', after: '(?:[ \\t\\r\\n]|$)' }),
	pattern('<', { atBreak: true, after: '[!/?A-Za-z]' }),
	pattern('<', { after: '[!/?A-Za-z]', inside: PHRASING, outside: FULL_PHRASING_SPANS }),
	pattern('<>', { inside: DESTINATION_LITERAL }),
	// Unlike in remark-stringify, as other parsers may not see the link.
	pattern('<', { after: '[!/?A-Za-z]', inside: TITLE }),
	pattern('<', { before: '[( ]', inside: DESTINATION_RAW }),
	pattern('[]', { inside: LABEL }),
	pattern('\\', { after: EOL, inside: PHRASING }),
	pattern('`', { inside: LANG_GRAVE | META_GRAVE }),
];

const AUTOLINK_LITERAL_OUTSIDE = RESOURCE | LABEL;
const GFM = [
	pattern('@', { before: '[\\w+.-]', after: '[\\w.-]', inside: PHRASING, outside: AUTOLINK_LITERAL_OUTSIDE }),
	pattern('.', { before: '[Ww]{3}', inside: PHRASING, outside: AUTOLINK_LITERAL_OUTSIDE }),
	pattern(':', { before: '[PSps]', after: '/', inside: PHRASING, outside: AUTOLINK_LITERAL_OUTSIDE }),
	pattern('[', { inside: LABEL | PHRASING }),
	pattern('~', { inside: PHRASING, outside: FULL_PHRASING_SPANS }),
	pattern('\r\n|', { inside: TABLE_CELL }),
	pattern('|', { atBreak: true, after: '[\\t :-]' }),
	pattern(':', { atBreak: true, after: '-' }),
	pattern('-', { atBreak: true, after: '[:|-]' }),
];
const DIRECTIVES = [pattern(':', { atBreak: true, after: '::' }), pattern(']', { inside: DIRECTIVE_LABEL })];
const FRONTMATTER = [pattern('-', { atBreak: true, after: '-' }), pattern('+', { atBreak: true, after: '\\+' })];

// Kinds of ASCII characters in a scope, by their patterns: one that always matches, one that needs certain characters
// around it, one at a break (after a line ending and spaces, tabs or digits), right after or right before a line ending.
const FREE = 1;
const CONDITIONAL = 2;
const BREAK = 4;
const AFTER_EOL = 8;
const BEFORE_EOL = 16;

// The most characters before a match that a pattern looks at, for `[Ww]{3}`.
const MAX_LOOKBEHIND = 3;

// The patterns in scope for one mask of active constructs: a regex that finds the next match of any of them, one that
// tests for a match at `lastIndex`, and the kinds of their characters.
type Scope = { any: RegExp; at: RegExp; kinds: Uint8Array };

export class Unsafe {
	private readonly patterns: Pattern[];
	// Built once per mask, as `safe` runs for every text.
	private readonly scopes = new Map<number, Scope>();

	constructor(gfm: boolean, frontmatter: boolean, syntax?: SyntaxHooks) {
		this.patterns = [
			...BASE,
			...(gfm ? GFM : []),
			...(frontmatter ? FRONTMATTER : []),
			...(syntax?.[INLINE_MATH] ? [pattern('$', { inside: PHRASING, outside: FULL_PHRASING_SPANS })] : []),
			...(syntax?.[DIRECTIVE] ? DIRECTIVES : []),
		];
	}

	// Whether `safe` could change `input`: it has a backslash, a character with a pattern that matches it there, or a line
	// ending (in `input` or at its edges) next to a character whose patterns need one.
	private needsEscape(input: string, before: string, after: string, scope: Scope): boolean {
		const kinds = scope.kinds;

		for (let i = 0; i < input.length; i++) {
			const code = input.charCodeAt(i);

			if (code >= ASCII_SIZE) {
				continue;
			}

			const kind = kinds[code];

			if (kind & FREE || code === REVERSE_SOLIDUS) {
				return true;
			}

			if (kind & CONDITIONAL && conditionalMatch(input, before, after, i, scope)) {
				return true;
			}

			if (code !== LINE_FEED && code !== CARRIAGE_RETURN) {
				continue;
			}

			// Around a line ending: the character before it, and a break reaching past spaces, tabs and digits after it.
			const previous = i ? input.charCodeAt(i - 1) : before.charCodeAt(before.length - 1);
			const crlf = previous === CARRIAGE_RETURN && code === LINE_FEED;

			if (!crlf && (isLineEnding(previous) || (previous < ASCII_SIZE && kinds[previous] & BEFORE_EOL))) {
				return true;
			}

			if (code === CARRIAGE_RETURN && input.charCodeAt(i + 1) === LINE_FEED) {
				continue;
			}

			if (isLineEnding(input.charCodeAt(i + 1)) || breakReaches(input, i + 1, kinds)) {
				return true;
			}
		}

		return edgeNeedsEscape(input, before, after, kinds);
	}

	private scope(active: number): Scope {
		let scope = this.scopes.get(active);

		if (scope) {
			return scope;
		}

		const patterns = this.patterns.filter(
			(p) => (p.inside === -1 || (p.inside & active) !== 0) && (p.outside & active) === 0,
		);
		const source = patterns.map(patternSource).join('|');

		scope = { any: new RegExp(source, 'g'), at: new RegExp(source, 'y'), kinds: new Uint8Array(ASCII_SIZE) };
		this.scopes.set(active, scope);

		for (const p of patterns) {
			const kind = patternKind(p);

			for (const character of p.characters) {
				scope.kinds[character.charCodeAt(0)] |= kind;
			}
		}

		return scope;
	}

	/**
	 * Escapes `input` for its context: `active` is the mask of constructs it's in, and `before` and `after` are the output
	 * around it. `encode` is a character code that gets a character reference instead of a backslash, or 0. Unlike
	 * mdast-util-to-markdown's `safe`, every unsafe character gets an escape, also next to another one that has it.
	 */
	safe(active: number, input: string, before: string, after: string, encode: number): string {
		const scope = this.scope(active);

		// Most text needs no escapes, which one pass over it with the character kinds of the scope can tell.
		if (!this.needsEscape(input, before, after, scope)) {
			return input;
		}

		const any = scope.any;
		const value = before + input + after;
		const offset = before.length;
		const end = offset + input.length;
		let start = offset;
		let result = '';

		any.lastIndex = start;

		for (let match = any.exec(value); match && match.index < end; match = any.exec(value)) {
			const position = match.index;
			const code = value.charCodeAt(position);

			if (code === LOW_LINE && value.charCodeAt(position - 1) !== LOW_LINE) {
				const runEnd = intrawordEnd(value, position, offset, end);

				if (runEnd) {
					any.lastIndex = runEnd;
					continue;
				}
			}

			result += escapeBackslashes(value.slice(start, position), REVERSE_SOLIDUS);
			result +=
				isPunctuation(code) && code !== encode ? '\\' + value.charAt(position) : encodeCharacterReference(code);
			start = position + 1;
		}

		return result + escapeBackslashes(value.slice(start, end), value.charCodeAt(end));
	}
}

// The end of the underscore run at `start` if it's inside a word, so it needs no escapes, or else 0.
function intrawordEnd(value: string, start: number, offset: number, end: number): number {
	let runEnd = start + 1;

	while (runEnd < end && value.charCodeAt(runEnd) === LOW_LINE) {
		runEnd++;
	}

	const previous = codePointBefore(value, start);
	const next = value.codePointAt(runEnd);

	return next !== undefined &&
		classifyCharacter(previous) === 0 &&
		classifyCharacter(next) === 0 &&
		!(start - size(previous) === offset && spanMarker(value.charCodeAt(offset - 1))) &&
		!(runEnd === end - size(next) && spanMarker(value.charCodeAt(end)))
		? runEnd
		: 0;
}

function patternKind(p: Pattern): number {
	if (p.atBreak) {
		return BREAK;
	}

	if (p.before === EOL || p.before === LF) {
		return AFTER_EOL;
	}

	if (p.after === EOL) {
		return BEFORE_EOL;
	}

	return !p.before && !p.after ? FREE : CONDITIONAL;
}

// Whether a pattern that needs certain characters around `input[i]` (up to three before, one after) may match there.
function conditionalMatch(input: string, before: string, after: string, i: number, { at }: Scope): boolean {
	// Near the edges, look at the context too.
	const value = i < MAX_LOOKBEHIND || i + 1 >= input.length ? before + input + after : input;

	at.lastIndex = value === input ? i : before.length + i;

	return at.test(value);
}

// Whether a line ending in the context of `input` is next to a character of it whose patterns need one: a line ending
// after it, or before it in `before`, past spaces, tabs and digits.
function edgeNeedsEscape(input: string, before: string, after: string, kinds: Uint8Array): boolean {
	const last = input.charCodeAt(input.length - 1);

	if (isLineEnding(after.charCodeAt(0)) && last < ASCII_SIZE && kinds[last] & BEFORE_EOL) {
		return true;
	}

	let b = before.length;

	while (b > 0 && isSpaceTabOrDigit(before.charCodeAt(b - 1))) {
		b--;
	}

	return b > 0 && isLineEnding(before.charCodeAt(b - 1)) && breakReaches(input, 0, kinds);
}

// Whether a pattern for the start of a line can match at `from`, right after a line ending, or after spaces, tabs and digits.
function breakReaches(input: string, from: number, kinds: Uint8Array): boolean {
	for (let i = from; i < input.length; i++) {
		const code = input.charCodeAt(i);

		if (code < ASCII_SIZE && kinds[code] & (i === from ? BREAK | AFTER_EOL : BREAK)) {
			return true;
		}

		if (!isSpaceTabOrDigit(code)) {
			return false;
		}
	}

	return false;
}

function isSpaceTabOrDigit(code: number): boolean {
	return code === SPACE || code === TAB || digit(code);
}

// The context before is a lookbehind after the character, so that most characters fail on the first check.
function patternSource({ characters, atBreak, before, after }: Pattern): string {
	const context = (atBreak ? '[\\r\\n][\\t ]*' : '') + before;

	return (
		'[' +
		characters.replaceAll(/[\\\]]/g, '\\$&') +
		']' +
		(context && `(?<=${context}[^])`) +
		(after && `(?=${after})`)
	);
}

// Doubles backslashes before ASCII punctuation, including a final one before `next`, so they stay literal.
function escapeBackslashes(value: string, next: number): string {
	const escaped = value.replaceAll(/\\(?=[!-/:-@[-`{-~])/g, '\\\\');

	return escaped.endsWith('\\') && isPunctuation(next) ? escaped + '\\' : escaped;
}

function size(code: number): number {
	return code > LAST_BMP_CODE_POINT ? 2 : 1;
}

// The character next to a span's marker may get encoded, which makes it punctuation for an underscore on its other side.
function spanMarker(code: number): boolean {
	return code === ASTERISK || code === LOW_LINE || code === TILDE;
}

export function encodeCharacterReference(code: number): string {
	return '&#x' + code.toString(16).toUpperCase() + ';';
}

export const WHITESPACE = 1;
export const PUNCTUATION = 2;

// Classifies a code point as the parser does, or 0 for neither.
export function classifyCharacter(code: number): number {
	if (whitespace(code)) {
		return WHITESPACE;
	}

	return punctuation(code) ? PUNCTUATION : 0;
}
