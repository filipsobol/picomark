import { HTML, NEWLINE, TRUSTED, holdsBlocks } from '../common/kinds.ts';
import { escapeHtml, letter, matchEnd, skipSpace } from './shared.ts';
import { filterTags } from './tag-filter.ts';
import type { Blocks } from '../parse/block.ts';
import type { Inline } from '../parse/inline.ts';
import type { HtmlRenderer } from '../render/tree.ts';

// CommonMark's HTML block types (start conditions), which `htmlType` returns. Types 6 and 7 end at a blank line.
const HTML_RAW = 1;
const HTML_COMMENT = 2;
const HTML_INSTRUCTION = 3;
const HTML_DECLARATION = 4;
const HTML_CDATA = 5;

export const HTML_BLOCK_TAG = 6;
export const HTML_TAG = 7;

// What ends raw HTML, by HTML block type: nothing for the types that need more than a string search.
export const HTML_END: string[] = ['', '', '-->', '?>', '>', ']]>', '', ''];

// The parts of an open or closing tag. Whitespace in it may include one line ending. `htmlTag` repeats ATTRIBUTE itself,
// as a group repeated in a regex overflows V8's regex stack on tags of a few megabytes.
// Without the `i` flag, which makes V8 compile them up to four times slower.
const TAG_NAME = /<[a-zA-Z][a-zA-Z\d-]*/y;
const CLOSING_TAG = /<\/[a-zA-Z][a-zA-Z\d-]*[ \t]*(?:\n[ \t]*)?>/y;
const ATTRIBUTE =
	/(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)[a-zA-Z_:][\w.:-]*(?:[ \t]*(?:\n[ \t]*)?=[ \t]*(?:\n[ \t]*)?(?:"[^"]*"|'[^']*'|[^ \t\n"'<=>`]+))?/y;
const TAG_END = /[ \t]*(?:\n[ \t]*)?\/?>/y;

// Never matches an autolink, which has a `:` or `@` before its first space, `/>` or `>`.
export function htmlTag(text: string, start: number): number {
	let end = matchEnd(TAG_NAME, text, start);

	if (end === -1) {
		return matchEnd(CLOSING_TAG, text, start);
	}

	for (let next = end; next !== -1; next = matchEnd(ATTRIBUTE, text, end)) {
		end = next;
	}

	return matchEnd(TAG_END, text, end);
}

export function inlineHtml(scan: Pick<Inline, 'missingHtmlEnd'>, text: string, start: number): number {
	const type = declarationType(text, start);

	if (type === 0) {
		return htmlTag(text, start);
	}

	if (scan.missingHtmlEnd & (1 << type)) {
		return -1;
	}

	// From right after `<!` or `<?`, as `<!-->` and `<!--->` are whole comments.
	const close = text.indexOf(HTML_END[type], start + 2);

	if (close !== -1) {
		return close + HTML_END[type].length;
	}

	scan.missingHtmlEnd |= 1 << type;

	return -1;
}

const RAW_START = /<(?:pre|script|style|textarea)(?=[ \t\r\n>]|$)/iy;
const RAW_END = /<\/(?:pre|script|style|textarea)>/i;
const BLOCK_TAG_START =
	/<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t\r\n>]|\/>|$)/iy;

function declarationType(text: string, start: number): number {
	if (text.startsWith('<?', start)) {
		return HTML_INSTRUCTION;
	}

	if (text.startsWith('<!--', start)) {
		return HTML_COMMENT;
	}

	if (text.startsWith('<![CDATA[', start)) {
		return HTML_CDATA;
	}

	return text.startsWith('<!', start) && letter(text.charCodeAt(start + 2)) ? HTML_DECLARATION : 0;
}

export function htmlType(text: string, start: number, end: number, interrupt: boolean): number {
	const type = declarationType(text, start);

	if (type !== 0) {
		return type;
	}

	if (matchEnd(RAW_START, text, start) !== -1) {
		return HTML_RAW;
	}

	if (matchEnd(BLOCK_TAG_START, text, start) !== -1) {
		return HTML_BLOCK_TAG;
	}

	if (interrupt) {
		return 0;
	}

	// A type-7 line is one complete tag, as inline raw HTML has it, then only spaces and tabs.
	const tagEnd = htmlTag(text, start);

	return tagEnd !== -1 && tagEnd <= end && skipSpace(text, tagEnd) === end ? HTML_TAG : 0;
}

export function endsHtml(type: number, source: string, from: number, to: number): boolean {
	if (type >= HTML_BLOCK_TAG) {
		return false;
	}

	// Only the line: searches in the source could run far past it.
	const text = source.slice(from, to);

	return type === HTML_RAW ? RAW_END.test(text) : text.includes(HTML_END[type]);
}

export function htmlBlockStart(
	blocks: Blocks,
	parentDepth: number,
	first: number,
	end: number,
	interrupt: boolean,
): boolean {
	const type = htmlType(blocks.source, first, end, interrupt);

	if (!type) {
		return false;
	}

	blocks.close(parentDepth);
	blocks.data.setCount(blocks.push(HTML, blocks.pos), type);

	return true;
}

// Like browsers, `<!-->` and `<!--->` are whole comments, and one that never closes takes the rest.
const COMMENT = /<!--(?:-?>|[\s\S]*?(?:-->|$))/g;

// The only tag that stays HTML, before and after escaping: keep both in sync. `\s` would match characters that browsers
// read as part of the tag name.
export const BR: RegExp = /(<br[ \t\n\f\r]*\/?>)/i;

const ESCAPED_BR = /&lt;(br[ \t\n\f\r]*\/?)&gt;/gi;

// Raw HTML as text, without comments, which authors don't mean to show.
export function htmlText(html: string): string {
	return html.replace(COMMENT, '');
}

// Raw HTML from the document as text, except for `<br>`, or as is if it's `trusted`.
export function renderHtml(
	{ dangerous, tagFilter }: Pick<HtmlRenderer, 'dangerous' | 'tagFilter'>,
	html: string,
	block: boolean,
	trusted: boolean = dangerous,
): string {
	if (trusted) {
		return tagFilter ? filterTags(html) : html;
	}

	const text = escapeHtml(htmlText(html)).replace(ESCAPED_BR, '<$1>');

	if (!block) {
		return text;
	}

	const content = text.trim();

	return content && '<p>' + content + '</p>\n';
}

export function parseRawHtml(inline: Inline, text: string, i: number): number {
	let end = inlineHtml(inline, text, i);

	if (end !== -1) {
		end = inline.syntax?.rawHtml?.inlineEnd(text, i, end) ?? end;
		inline.leaf(HTML, i, end, text.slice(i, end));
	}

	return end;
}

export function renderHtmlNode(renderer: HtmlRenderer, n: number): string {
	const tree = renderer.tree;
	const trusted = renderer.dangerous || (tree.flags(n) & TRUSTED) !== 0;
	const block = holdsBlocks(tree.kind(tree.parent(n)));
	const html = renderer.wrap(n, renderHtml(renderer, tree.value(n), block, trusted));

	return trusted && tree.flags(n) & NEWLINE ? html + '\n' : html;
}
