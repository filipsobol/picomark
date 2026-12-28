import data from './html-markdown.json' with { type: 'json' };
import type { MdastNode } from '@picomark/node';
import type { HtmlToMarkdownOptions } from '@picomark/node/html';

// What rehype-parse + rehype-remark (+ remark-gfm + remark-stringify) make of synthetic cases and of the bench
// fixtures rendered to HTML by markdownToHtml (stored too), written by `pnpm --filter @picomark/tests generate`.
export const expected = data as unknown as {
	cases: { name: string; html: string; options?: HtmlToMarkdownOptions; markdown: string; mdast: MdastNode }[];
	fixtures: Record<string, { html: string; markdown: string }>;
};

// Cases where picomark's Markdown differs from remark-stringify's on purpose, by kind of difference.
export const differences: Map<string, string> = new Map([
	// Markdown output: inline code is written on one line.
	['inline code', '`a b` `Ctrl` `s` `t` `v` `a b`\n'],
	['to-text rows', '`h a b`\n'],
	// Markdown output: blocks inside phrasing, headings and table cells give way to their content.
	['link around flow', '[a](x)\n\n[b](x)\n\n[c](x)\n\n* [d](x)\n'],
	// Markdown output: phrasing in a list item becomes a paragraph, and list items outside a list get one.
	['list content outside items', '* text\n\n  a\n\n  more\n\n1. **x**\n'],
	['list items outside lists', '* a\n* b\n\n  c\n* d\n'],
	// HTML to Markdown: formatting and links go into the blocks in them.
	['unclosed elements at end of file', '* **a**\n  > **b**\n  >\n  > |       |\n  > | ----- |\n  > | **c** |\n'],
	['table in paragraph, quirks', 'a b c\n'],
	// Markdown output: blocks in table cells are written on lines of their own, with `<br>` between them.
	['table cell content', '|        |   |      |\n| ------ | - | ---- |\n| a<br>b | x | a\\|b |\n'],
	// Markdown output: spans in spans of their kind are written as one.
	['more than three identical formatting elements', '**x**\n\n**y**\n'],
	// Markdown output: spaces at the edges of spans move out of them.
	['empty emphasis', 'a b\n'],
	['whitespace collapse', 'a b\n\na **b** c\n\na b\n\nx\n'],
	// Markdown output: empty paragraphs and lists are left out.
	['empty paragraph', 'x\n\na\n'],
	['list without items', '* a\n* b\n'],
	// HTML to Markdown: URLs are encoded as `markdownToHtml` encodes them, and anchors without `href` aren't links.
	['links', '[rel](/x) [abs](https://e.com "t t") none [empty]() [space](a%20b)\n'],
	['link and image urls', '[e](https://e.com/%E2%82%AC?q=a%20b) [pct](/%E2%82%AC) ![i](/a%20b.png) named\n'],
	// HTML to Markdown: white space in text, inline code and table cells is collapsed as HTML shows it.
	['whitespace in cells', '|       |     |\n| ----- | --- |\n| `a b` | c d |\n'],
	// HTML to Markdown: a table with a table in it gives way to its content, and captions are kept.
	['table nested', '|    |   |\n| -- | - |\n| in | x |\n| y  |   |\n\nout\n'],
	['table caption and colgroup', 'cap\n\n|   |\n| - |\n| x |\n'],
	// HTML to Markdown: images without a URL become their description, and frames without a title show their URL.
	['images', '![A b](a.png "T") ![](b.png) x\n'],
	['iframe', '[Frame title](f.html) [f.html](f.html)\n'],
	// HTML to Markdown: hidden elements are left out.
	['hidden', 'ab c\n'],
	['display none', 'a cd\n'],
	// HTML to Markdown: items with more than one block in a spread list are spread.
	['loose list with a nested list', '* A:\n\n  * x\n\n* B\n\n  C\n'],
	// HTML to Markdown: code languages and cell alignment are also read where highlighters and editors write them.
	['pre lang on pre', '```js\na\n```\n\n```py\nb\n```\n\n```rb\nc\n```\n'],
	['table align style', '|  a  |  b |  c |\n| :-: | -: | -: |\n'],
	// HTML to Markdown: empty links are left out.
	['empty link', 'z\n'],
	['unclosed links', '[a](1)[b](2)\n\n[c](3)[d](4)\n'],
]);

// Cases where the mdast differs too: empty links, a list right after an item, which goes into it, and the differences in
// HTML to Markdown above.
export const treeDifferences: Set<string> = new Set([
	'empty link',
	'unclosed links',
	'list without items',
	'inline code',
	'to-text rows',
	'links',
	'link and image urls',
	'table nested',
	'table caption and colgroup',
	'images',
	'iframe',
	'link around flow',
	'unclosed elements at end of file',
	'whitespace in cells',
	'hidden',
	'display none',
	'loose list with a nested list',
	'pre lang on pre',
	'table align style',
]);
