import { COLON, LEFT_SQUARE_BRACKET, LESS_THAN_SIGN, SPACE } from '../common/chars.ts';
import { footnoteLabel } from '../syntax/footnote.ts';
import { linkLabel } from '../syntax/link.ts';
import { HTML_BLOCK_TAG, HTML_TAG, endsHtml, htmlType, inlineHtml } from '../syntax/raw-html.ts';
import { backslashesBefore, isLineEnding, isSpace, matchEnd, skipSpace } from '../syntax/shared.ts';
import { encodeCharacterReference } from './escape.ts';
import type { SyntaxHooks } from '../common/syntax.ts';

export const FOOTNOTE_INDENT = '    ';

const EMAIL_LOCAL = /[\w.!#$%&'*+/=?^`{|}~-]*/y;
const EMAIL_REST = /(?:(@)[a-zA-Z\d.-]*)?(>)?/y;
const EMAIL_LOCAL_NEXT = /^[\w.!#$%&'*+/=?^`{|}~@-]/;
const EMAIL_DOMAIN_NEXT = /^[a-zA-Z\d.>-]/;
// What starts a block quote, a fence, or an ATX heading or list item, which need a space, a tab or the end of the
// line after their marker. Of the ordered items, only number 1 can interrupt a paragraph.
const PARAGRAPH_INTERRUPT = /(?:>|```|~~~|(?:#{1,6}|[*+-]|0{0,8}1[.)])(?:[ \t]|$))/y;
// Lines of only the characters that thematic breaks, setext underlines and, with GFM, table delimiter rows are made
// of, or blank lines.
const RULE_OR_DELIMITER_ROW = /^[-*_=|: \t]*$/;
const RULE_OR_SETEXT = /^[-*_= \t]*$/;
const LINE_ENDING = /[\r\n]/;
// A line ending before a blank line, keeping a CRLF together: a raw CR before an encoded LF would read back as an LF.
const BEFORE_BLANK_LINE = /(?:\r\n|\r(?!\n)|\n)(?=[ \t]*[\r\n])/g;

export function hasLineEnding(value: string): boolean {
	return value.includes('\n') || value.includes('\r');
}

function lineEnd(value: string): number {
	const end = value.search(LINE_ENDING);

	return end === -1 ? value.length : end;
}

// Unlike remark-stringify, the written text of a link, image or reference can't read as a footnote call or definition
// with the `[` before it (`[^a]`, `[^a]: x`): it can't start with `^` and have no whitespace up to the first `]`.
export function escapeFootnoteLike(text: string): string {
	return /^\^[^ \t\r\n\]]*(?:\]|$)/.test(text) ? '\\' + text : text;
}

// Encodes a space before each line of written paragraph `value` that would start a block: an HTML block, a footnote
// definition, or on the first line, a complete tag alone or a definition. Whitespace at the start is encoded too.
export function guardLines(value: string, gfm: boolean): string {
	const guarded = value.replaceAll(/(^|[\r\n])([ \t]*)(?=[<[])/g, (match, end: string, space: string, at: number) => {
		const start = at + match.length;
		const first = !end;
		const label = value.charCodeAt(start) === LEFT_SQUARE_BRACKET;
		const starts = label
			? (first && value.charCodeAt(linkLabel(value, start)) === COLON) ||
				(gfm && value.charCodeAt(footnoteLabel(value, start)) === COLON)
			: htmlType(value, start, start + lineEnd(value.slice(start)), !first) !== 0;

		return starts ? end + encodeCharacterReference(SPACE) + space : match;
	});

	return encodeLeadingSpace(guarded);
}

// Encodes a space or tab at the start of `value`. If only whitespace comes before a line ending, the rest of it goes, so
// that it can't make a hard break.
export function encodeLeadingSpace(value: string): string {
	const head = value.charCodeAt(0);

	if (!isSpace(head)) {
		return value;
	}

	const rest = skipSpace(value, 1);

	return encodeCharacterReference(head) + value.slice(isLineEnding(value.charCodeAt(rest)) ? rest : 1);
}

// In tables, pipes need a backslash, even in code and HTML.
export function escapePipes(value: string): string {
	return value.replaceAll('|', (pipe, i: number) => (backslashesBefore(value, i) % 2 ? pipe : '\\|'));
}

// Whether `line` after a line of a paragraph would end the paragraph or turn it into something else, at any indentation
// and whatever is written after a space at its end: a blank line, an ATX heading, a block quote, a fence, a footnote
// definition, an HTML block, a list item, or a thematic break, setext underline or table delimiter row.
// Keep this in step with the block starts in block.ts (`leafStart`, list items, tables) when syntax is added.
export function interruptsParagraph(line: string, gfm: boolean, syntax: SyntaxHooks | undefined): boolean {
	const i = skipSpace(line, 0);

	PARAGRAPH_INTERRUPT.lastIndex = i;

	return (
		PARAGRAPH_INTERRUPT.test(line) ||
		(gfm && line.startsWith('[^', i)) ||
		(syntax !== undefined && (line.startsWith('$$', i) || line.startsWith(':::', i))) ||
		// A complete tag (type 7) can't interrupt a paragraph.
		(line.charCodeAt(i) === LESS_THAN_SIGN && htmlType(line, i, line.length, true) !== 0) ||
		// Also true for a blank line. `|` and `:` only matter for remark-gfm's table delimiter rows.
		(gfm ? RULE_OR_DELIMITER_ROW : RULE_OR_SETEXT).test(line)
	);
}

// Unlike remark-stringify, a `<` that could start an email autolink, which the escapes for tags miss when the address
// starts with a character other than a letter (`<$@b.c>`), gets a backslash. The address may go on past the text in
// what `after` starts (`<$*x*@b.c>`), and a table cell reads `\|` as `|`, so the scan allows for both.
export function escapeEmailAutolinks(value: string, after: string): string {
	return value.replaceAll('<', (angle, i: number) =>
		backslashesBefore(value, i) % 2 === 0 && emailAutolinkStart(value, i + 1, after) ? '\\<' : angle,
	);
}

function emailAutolinkStart(value: string, start: number, after: string): boolean {
	let end = matchEnd(EMAIL_LOCAL, value, start);

	// A loop, as a regex that repeats a group overflows the stack on megabytes of text.
	while (value.startsWith('\\|', end)) {
		end = matchEnd(EMAIL_LOCAL, value, end + 2);
	}

	EMAIL_REST.lastIndex = end;

	const [rest, at, close] = EMAIL_REST.exec(value)!;

	// The local part can't be empty.
	if (at && end === start) {
		return false;
	}

	if (close) {
		return at !== undefined;
	}

	return end + rest.length === value.length && (at ? EMAIL_DOMAIN_NEXT : EMAIL_LOCAL_NEXT).test(after);
}

// Encodes the line endings before blank lines. A lone backslash before one would then escape the `&`, so it's doubled.
export function encodeBlankLines(value: string): string {
	return value.replaceAll(BEFORE_BLANK_LINE, (end, i: number) =>
		[...end].reduce(
			(result, character) => result + encodeCharacterReference(character.charCodeAt(0)),
			backslashesBefore(value, i) % 2 ? '\\' : '',
		),
	);
}

export function longestStreak(value: string, character: string): number {
	const runs = value.match(new RegExp(`[${character}]+`, 'g')) ?? [];

	return runs.reduce((longest, run) => Math.max(longest, run.length), 0);
}

// The shortest run of `character` that `value` doesn't have exactly.
export function freeRun(value: string, character: string): number {
	if (!value.includes(character)) {
		return 1;
	}

	const runs = new Set(value.match(new RegExp(`[${character}]+`, 'g'))!.map((run) => run.length));
	let size = 1;

	while (runs.has(size)) {
		size++;
	}

	return size;
}

export function needsEnclosing(url: string): boolean {
	return url.charCodeAt(0) === LESS_THAN_SIGN || /[\0- \x7f]/.test(url);
}

// A URL that can be an autolink: a scheme, and no control characters, spaces, `<` or `>`. Like remark-stringify, schemes
// with digits are left out. Unlike it, so are those over 32 characters, which autolinks can't have.
export const AUTOLINK_URL: RegExp = /^[a-z][+.a-z-]{1,31}:[^\0- <>\x7f]*$/i;

export function endsAtBlankLine(value: string): boolean {
	const kind = htmlKind(value);

	return kind === 0 || kind === HTML_BLOCK_TAG || kind === HTML_TAG;
}

// Whether HTML `value` is a single HTML block, as from the parser: nothing follows the line or blank line that ends it.
export function singleHtmlBlock(value: string, syntax: SyntaxHooks | undefined): boolean {
	const kind = htmlKind(value);

	return kind < HTML_BLOCK_TAG
		? kind !== 0 && !endsHtml(kind, value, 0, Math.max(value.lastIndexOf('\n'), value.lastIndexOf('\r')) + 1)
		: !/(?:\n|\r(?!\n))[ \t]*[\r\n]/.test(syntax?.rawHtml?.outside(value) ?? value);
}

export function unclosedHtml(value: string): boolean {
	const kind = htmlKind(value);

	return kind !== 0 && kind < HTML_BLOCK_TAG && !endsHtml(kind, value, 0, value.length);
}

// Whether HTML `value` goes in a paragraph: after phrasing (`run`), if it can't be a block from a parser or is one tag or
// comment, which reads back as inline HTML. Otherwise only if both, as plugins that unwrap paragraphs can leave it.
export function inlineHtmlOnly(value: string, run: boolean): boolean {
	const inline = inlineHtml({ missingHtmlEnd: 0 }, value, 0) === value.length;

	return run ? inline || !htmlKind(value) : inline && !htmlKind(value);
}

// The HTML block type (CommonMark's 1–7, or 0 for none) that the first line of `text` starts, as the parser reads it.
export function htmlKind(text: string): number {
	// Spaces and tabs before it keep a line an HTML block, or make it code, which needs the same care.
	const start = skipSpace(text, 0);

	return text.charCodeAt(start) === LESS_THAN_SIGN ? htmlType(text, start, lineEnd(text), false) : 0;
}
