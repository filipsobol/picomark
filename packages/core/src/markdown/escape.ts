// Derived from mdast-util-to-markdown and mdast-util-gfm-table (MIT, © Titus Wormer); see LICENSE.
// Escaping for Markdown output: mdast-util-to-markdown's `unsafe` patterns and `safe`, plus the patterns of
// mdast-util-gfm and mdast-util-frontmatter. Patterns are data that each scope compiles into regexes.
import { ASTERISK, GRAVE_ACCENT, LAST_BMP_CODE_POINT, LOW_LINE, REVERSE_SOLIDUS, TILDE } from '../common/chars.ts';
import { DIRECTIVE, INLINE_MATH } from '../common/kinds.ts';
import { codePointBefore, punctuation } from '../parse/inline-scan.ts';
import { isLineEnding, isPunctuation, whitespace } from '../syntax/shared.ts';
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
export const TABLE_CELL = 2048;
export const DIRECTIVE_LABEL = 4096;

// `characters` are unsafe where `before` (after a line ending and white space, if `atBreak`) and `after`, as regex
// sources, match around them, inside any construct of the mask `inside` (-1 for everywhere) and none of `outside`.
type Pattern = { characters: string; atBreak: boolean; before: string; after: string; inside: number; outside: number };

const EOL = '[\\r\\n]';
const LF = '\\n';
const EMAIL_LOCAL = "[\\w.!#$%&'*+/=?^`{|}~-]";
const TITLE = TITLE_QUOTE | TITLE_APOSTROPHE;
// The destination and title of a link or image.
const RESOURCE = DESTINATION_LITERAL | DESTINATION_RAW | TITLE;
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
	pattern('\n', { after: EOL, inside: PHRASING | TITLE }),
	// Keeps a CRLF whole, as its CR is always encoded.
	pattern('\n', { before: '\\r', inside: TITLE }),
	pattern('!', { after: '\\[', inside: PHRASING, outside: RESOURCE }),
	pattern('"', { inside: TITLE_QUOTE }),
	pattern('#=>[_`~', { atBreak: true }),
	pattern('#', { inside: HEADING_ATX, after: '(?:[\\r\\n]|$)' }),
	pattern('&', {
		after: '[#A-Za-z]',
		inside: CODE_INFO | DESTINATION_LITERAL | DESTINATION_RAW | PHRASING | TITLE,
	}),
	pattern("'", { inside: TITLE_APOSTROPHE }),
	pattern('()', { inside: DESTINATION_RAW }),
	pattern('(', { before: '\\]', inside: PHRASING, outside: RESOURCE }),
	pattern(')', { atBreak: true, before: '\\d+' }),
	pattern('*', { atBreak: true, after: '[ \\t\\r\\n*]' }),
	pattern('*[_`', { inside: PHRASING, outside: RESOURCE }),
	pattern('+', { atBreak: true, after: '[ \\t\\r\\n]' }),
	pattern('-', { atBreak: true, after: '[ \\t\\r\\n-]' }),
	pattern('.', { atBreak: true, before: '\\d+', after: '(?:[ \\t\\r\\n]|$)' }),
	// A tag or, unlike in remark-stringify, an email autolink (`<$@b.c>`), whose address may go on after the text.
	pattern('<', {
		after: `(?:[!/?A-Za-z]|${EMAIL_LOCAL}+(?:@|$))`,
		inside: PHRASING,
		outside: RESOURCE,
	}),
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
	pattern('~', { inside: PHRASING, outside: RESOURCE }),
	pattern('\n|', { inside: TABLE_CELL }),
	pattern('|', { atBreak: true, after: '[\\t :-]' }),
	pattern(':', { atBreak: true, after: '-' }),
	pattern('-', { atBreak: true, after: '[:|-]' }),
];
const DIRECTIVES = [pattern(':', { atBreak: true, after: '::' }), pattern(']', { inside: DIRECTIVE_LABEL })];
const FRONTMATTER = [pattern('+', { atBreak: true, after: '\\+' })];

// The patterns in scope for one mask of active constructs: a regex that finds the next match of any of them, and two that
// together match any text that `any` could match in, and few others. `start` is for text right after a line ending.
type Scope = { any: RegExp; some: RegExp; start: RegExp };

export class Unsafe {
	private readonly patterns: Pattern[];
	// Built once per mask, as `safe` runs for every text.
	private readonly scopes = new Map<number, Scope>();

	constructor(gfm: boolean, frontmatter: boolean, syntax?: SyntaxHooks) {
		this.patterns = [
			...BASE,
			...(gfm ? GFM : []),
			...(frontmatter ? FRONTMATTER : []),
			...(syntax?.[INLINE_MATH] ? [pattern('$', { inside: PHRASING, outside: RESOURCE })] : []),
			...(syntax?.[DIRECTIVE] ? DIRECTIVES : []),
		];
	}

	private scope(active: number): Scope {
		let scope = this.scopes.get(active);

		if (scope) {
			return scope;
		}

		const patterns = this.patterns.filter(
			(p) => (p.inside === -1 || (p.inside & active) !== 0) && (p.outside & active) === 0,
		);

		scope = {
			// The character class first, as V8 then skips all other characters quickly.
			any: new RegExp(`(?=${characterClass(patterns)})(?:${patterns.map(patternSource).join('|')})`, 'g'),
			// Any line ending, as many patterns match only next to one.
			some: new RegExp(
				characterClass([...patterns.filter((p) => !p.atBreak && !nextToLineEnding(p)), pattern('\\\r\n', {})]),
			),
			start: new RegExp(`^(?:[\\t ]|\\d*${characterClass(patterns.filter((p) => p.atBreak))})`),
		};
		this.scopes.set(active, scope);

		return scope;
	}

	/**
	 * Escapes `input` for its context: `active` is the mask of constructs it's in, and `before` and `after` are the output
	 * around it. Unlike mdast-util-to-markdown's `safe`, every unsafe character gets an escape, also next to another one
	 * that has it.
	 */
	safe(active: number, input: string, before: string, after: string): string {
		const scope = this.scope(active);

		if (
			!scope.some.test(input) &&
			// A longer `before`, which is rare, may have the line ending anywhere.
			!((before.length > 1 || isLineEnding(before.charCodeAt(0))) && scope.start.test(input)) &&
			!(isLineEnding(after.charCodeAt(0)) && whitespace(input.charCodeAt(input.length - 1)))
		) {
			return input;
		}

		const any = scope.any;
		const value = before + input + after;
		const offset = before.length;
		const end = offset + input.length;
		let start = offset;
		let result = '';

		any.lastIndex = start;

		// Matches are one character long. `exec` would allocate an array for each.
		while (any.test(value) && any.lastIndex <= end) {
			const position = any.lastIndex - 1;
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
				isPunctuation(code) && !(code === GRAVE_ACCENT && active & CODE_INFO)
					? '\\' + value.charAt(position)
					: encodeCharacterReference(code);
			start = position + 1;
		}

		if (start === offset && !input.includes('\\')) {
			return input;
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

function nextToLineEnding(p: Pattern): boolean {
	return p.characters === '\t ' && (p.before === EOL || p.after === EOL);
}

// The context before is a lookbehind after the character, so that most characters fail on the first check.
function patternSource({ characters, atBreak, before, after }: Pattern): string {
	const context = (atBreak ? '[\\r\\n][\\t ]*' : '') + before;

	return characterClass([{ characters }]) + (context && `(?<=${context}[^])`) + (after && `(?=${after})`);
}

function characterClass(patterns: Pick<Pattern, 'characters'>[]): string {
	return '[' + patterns.map((p) => p.characters.replaceAll(/[-\\\]^]/g, '\\$&')).join('') + ']';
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
