// Seeded fuzzers, mostly for the round-trip invariant: converting to Markdown and parsing again must not give links,
// images, HTML, definitions or frontmatter that the input didn't have. Others check properties such as idempotence and
// positions. `node/fuzz.test.ts` runs each briefly; `pnpm fuzz` (run.ts) runs long campaigns.

import rehypeStringify from 'rehype-stringify';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { normalizeLabel, normalizeUri } from '../../core/src/syntax/link.ts';
import { htmlText } from '../../core/src/syntax/raw-html.ts';
import { escapeHtml } from '../../core/src/syntax/shared.ts';
import { alerts } from '../../plugin-alerts/src/index.ts';
import { cjk } from '../../plugin-cjk/src/index.ts';
import { directives } from '../../plugin-directives/src/index.ts';
import { externalLinks } from '../../plugin-external-links/src/index.ts';
import { headingIds, headingText } from '../../plugin-heading-ids/src/index.ts';
import { highlight } from '../../plugin-highlight/src/index.ts';
import { math, mathml } from '../../plugin-math/src/index.ts';
import { toc } from '../../plugin-toc/src/index.ts';
import { checkEscaping, checkSafe } from './escape.ts';
import { checkPositions } from './positions.ts';
import { resolver, walk } from './walk.ts';
import type { Directive } from '../../plugin-directives/src/index.ts';
import type { Content, Context, MdastNode, MarkdownToMarkdownOptions, NodeView, Plugin, Syntax } from '@picomark/node';

export type Random = () => number;
/** A failing input: the generated parts (joined, the input), the options, and what went wrong. */
export type Failure = { input: string; options: object; problem: string; output?: string };
type Case = { parts: string[]; options: Record<string, unknown> };
type Fuzzer = {
	// Inputs in `pnpm test`, and per seed in `pnpm fuzz`.
	testCount: number;
	campaignCount: number;
	generate(random: Random): Case;
	// Returns a problem, or undefined. Exceptions other than `isLimitError` ones count as problems too.
	check(input: string, options: Record<string, unknown>): { problem: string; output?: string } | undefined;
};

/** xorshift32: the same sequence for a seed on every platform. */
export function rng(seed: number): Random {
	let s = seed >>> 0 || 1;

	return () => {
		s ^= s << 13;
		s >>>= 0;
		s ^= s >>> 17;
		s ^= s << 5;
		s >>>= 0;

		return s / 4294967296;
	};
}

// The documented errors for input whose output would be too large, or HTML nested too deeply to convert. Other errors,
// including other RangeErrors such as a stack overflow or an invalid string length, are problems.
export const isLimitError = (error: unknown): boolean =>
	error instanceof RangeError &&
	(error.message === 'picomark: the output would be too large' ||
		error.message === 'picomark: the HTML is nested too deeply to convert');

export const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)];

// Markdown syntax, character references, line endings, BOM, NUL and the shapes earlier bugs needed.
const MARKDOWN: string[] = [];

MARKDOWN.push('<', '>', '<!--', '-->', '<script>', '</script>', '<b>', '</b>', "<a href='x'>", '<?', '?>');
MARKDOWN.push('<![CDATA[', ']]>', '<!X', '`', '``', '```', '~~~', '~', '~~', '*', '_', '**', '__', '[', ']');
MARKDOWN.push('(', ')', '![', ']:', '[^', '^', ':', '"', "'", '\\', '&', '&amp;', '&lt;', '&#60;', '&#10;');
MARKDOWN.push('&#x20;', '&#xFEFF;', '\uFEFF', '\n', '\n', '\n', '\r', '\r\n', '\n\n', ' ', ' ', '  ', '\t', '    ');
MARKDOWN.push('-', '---', '+', '+++', '=', '===', '#', '## ', '1.', '1)', '2. ', '- ', '* ', '> ', '|', '|-|');
MARKDOWN.push('| - |', ':-:', 'www.a.co', 'http://a.co', 'https://x.y/z', 'a@b.co', 'mailto:a@b.co');
MARKDOWN.push('xmpp:a@b.co/r', 'ftp://x.y', 'a', 'b', 'x', 'foo', '[x]', '[ ]', '\0', '😀', '/', '.', '!', '@');
MARKDOWN.push('<a@b.co>', '<http://a.co>', '[a]: /u', '[^a]: n', '[^a]', '[a]', '<div>', '</div>', '<pre>');
MARKDOWN.push('<!a@b.co>', '<?a@b.co>', '<!b', '<?a', '@b.co>', '<!a:b>');
MARKDOWN.push('<x', '/>', '](', '](/u)', '](<', ' "t")', '<img src=x>', '<style>', '<textarea>', '<i\n');
MARKDOWN.push('[^%]', '[^%25]', '[^%]: x', '[^%25]: y', '[^a-2]', '[^a-2]: z', '[^A]', '\n\n[^a]: n');
MARKDOWN.push('[^%] [^%25]\n\n[^%]: x\n[^%25]: y\n\n', '[^a] [^a] [^a-2]\n\n[^a]: x\n[^a-2]: y\n\n');
MARKDOWN.push('[k][a\n<b>]', '[a\n<b>]', '\n\n[a <b>]: /u\n\n', '[k][&#97;\n\tb]\n===', '\n\n[a\tb]: /v\n\n');
MARKDOWN.push(
	'[k][a\n<b>]\n---\n\n[a <b>]: /u\n\n',
	'[k][a\n<http://evil.example>]\n---\n\n[a <http://evil.example>]: /u\n\n',
);
MARKDOWN.push("class='x'>", '$', '%', '\v', '\f', '\\\n', '  \n', '<$@b.c>', '\\<', '\\|', '&#38;#x20;');
// More shapes: footnote definitions in quotes in tight items, definitions after footnotes, tags alone
// on a paragraph over two lines, indented HTML blocks, code first in a footnote, labels starting with `^`, and `~`
// info strings.
MARKDOWN.push('- > [^b]: a\n  >\n  [a]: /u "<b>"\n', '1. > [^a]: x\n   >\n       <b>\n', '[^a]: x\n[a]: /u "<b>"\n');
MARKDOWN.push('- <i\n  class="x">\n  ```\n  <b>\n  ```\n', '- <i\n  class="x">\n  > &lt;b&gt;\n', '<i\nclass="x">\n');
MARKDOWN.push('  <?x?>\n', '  <div>\n', ' - a\n  <?x?>\n    <b>\n', '1.\n    <v>\n   =', '-\t<!--\n  <v>');
MARKDOWN.push('[^a]: ```\n    <b>\n    ```\n', '[\\^a]: /u', '[\\^b c]: /u\n', '[^b c]: /v\n', '[\\^b c]', '[^b c]');
MARKDOWN.push('[a]: /u\n    [^a]: n\n', '```~\n```\n', '~~~~', '~~~&#x7E;');

// Inline HTML over several lines, whose later lines would start a block or end the paragraph if they began a line of
// the output: at another indentation, in another container, or made by a plugin.
const HTML_LINES = ['<b title="x\n<script>">', '<!-- a\n\t# b\n-->', "<a\nhref='x'\n   >", '<!--\n- a\n\n1. b\n-->'];

HTML_LINES.push("<b c='\n===\n'>", '<b c="\n|-|\n">', "<b c='\n[^a]: n\n'>", '<b\r\nc>', '<!--\n```\n~~~\n-->');
HTML_LINES.push("<b c='\n* * *\n---\n'>", '<!--\r> a\r<div>\r-->', '<?\n+ a\n1) b\n?>');
HTML_LINES.push('<!--\n2. a\n#b\n####### c\n01. d\n-->');
MARKDOWN.push(...HTML_LINES);

const REFERENCES = ['&#13;', '&#9;', '&#32;', '&#35;', '&#62;', '&#45;', '&#43;', '&#42;', '&#95;', '&#96;', '&#126;'];

REFERENCES.push('&#124;', '&#91;', '&#93;', '&#58;', '&#61;', '&#92;', '&#64;', '&#46;', '&#49;', '&#41;', '&#33;');
REFERENCES.push('&#40;', '&#38;', '&#34;', '&#39;', '&#0;', '&#12;', '&#160;', '&#x2028;', '&#36;', '&#123;');
export const MARKDOWN_TOKENS: string[] = [...MARKDOWN, ...REFERENCES, ...REFERENCES];

// remark-stringify's options, each set now and then.
const STYLES: Record<string, unknown[]> = {
	bullet: ['*', '+', '-'],
	bulletOrdered: ['.', ')'],
	closeAtx: [true],
	emphasis: ['*', '_'],
	fence: ['`', '~'],
	incrementListMarker: [false],
	listItemIndent: ['one', 'tab', 'mixed'],
	quote: ['"', "'"],
	resourceLink: [true],
	rule: ['*', '-', '_'],
	setext: [true],
	strong: ['*', '_'],
	tightDefinitions: [true],
	firstLineBlank: [true],
	tableCellPadding: [false],
	tablePipeAlign: [false],
};

function styles(random: Random): Record<string, unknown> {
	const options: Record<string, unknown> = {};

	if (random() < 0.3) {
		return options;
	}

	for (const [name, values] of Object.entries(STYLES)) {
		if (random() < 0.3) {
			options[name] = pick(random, values);
		}
	}

	return options;
}

export function tokens(random: Random, list: readonly string[], max: number): string[] {
	return Array.from({ length: 1 + Math.floor(random() * max) }, () => pick(random, list));
}

// HTML: elements of every handler, attributes with hostile values, and empty or nested shapes for the writer's
// normalization (empties, stray list items, phrasing in flow, deletes in deletes, links in links).
const BLOCK = ['p', 'div', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'tr', 'td', 'th', 'h1', 'h3'];

BLOCK.push('pre', 'hr', 'section', 'details', 'summary', 'figure', 'caption', 'listing', 'textarea', 'center');

const INLINE = ['b', 'i', 'em', 'strong', 'del', 's', 'u', 'span', 'q', 'a', 'code', 'kbd', 'mark', 'sup', 'label'];
const LEAVES = ['', ' ', 'x', '&lt;img src=x&gt;', '&lt;b&gt;', '<br>', '<hr>', '<img>', "<img src=x alt=''>"];

LEAVES.push('<input type=checkbox>', '<input type=checkbox checked>', '<!-- c -->');
LEAVES.push(
	'~',
	'~~',
	'*',
	'_',
	'`',
	'``',
	'&#10;',
	'\n',
	'    &lt;i&gt;',
	'<code></code>',
	'<pre>&lt;img src=y&gt;</pre>',
);
LEAVES.push('[a]: /u', '---', '+++', '- ', '1. ', '&gt; ', '# ', '&lt;$@b.c&gt;', '|', ':', '&nbsp;', '<wbr>', '[x]');
LEAVES.push('^a', '^', '<audio src="*a*&lt;b&gt;">', '<video src=v title="]: &lt;b&gt;"></video>');
LEAVES.push('===', 'a@b.co', '1@', '@', '[x](y)', '\\', '&#xFEFF;', '&amp;lt;', 'www.a.co', 'http://a.co');

const ATTRIBUTE_VALUES = [
	'x',
	'#a',
	'http://a.co',
	'mailto:a@b.co',
	'mailto:script',
	'a b',
	'a\nb',
	'&lt;img src=x&gt;',
];

ATTRIBUTE_VALUES.push('javascript:x', '"q"', 'a|b', ']:', '&#10;&#10;b');

export function html(random: Random, depth: number, parts: string[]): void {
	const x = random();

	if (depth > 5 || x < 0.35) {
		parts.push(pick(random, LEAVES));

		return;
	}

	const tag = x < 0.7 ? pick(random, INLINE) : pick(random, BLOCK);
	let attributes = '';
	const value = () => pick(random, ATTRIBUTE_VALUES).replaceAll('"', '&quot;');

	if (tag === 'a') {
		attributes =
			` href="${value()}"` + (random() < 0.3 ? ` ${pick(random, ['title', 'aria-label'])}="${value()}"` : '');
	} else if (tag === 'ol' && random() < 0.3) {
		attributes = pick(random, [' start=7', ' start=1000000000']);
	} else if (tag === 'td' && random() < 0.2) {
		attributes = ' colspan=2';
	}

	parts.push(`<${tag}${attributes}>`);

	for (let i = Math.floor(random() * 4); i > 0; i--) {
		html(random, depth + 1, parts);
	}

	if (random() < 0.9 && tag !== 'hr') {
		parts.push(`</${tag}>`);
	}
}

// Plugin-built trees, restricted to shapes the writer promises to handle: definitions and HTML blocks, which plugins
// can put where Markdown can't hold them, are left out. HTML is never the first child of a phrasing node, so a paragraph
// never starts with it and acts as an HTML block; HTML after other content still covers inline HTML.
function phrasing(random: Random, depth: number): MdastNode[] {
	return Array.from({ length: 1 + Math.floor(random() * 3) }, (_, index): MdastNode => {
		const x = random();

		if (index === 0 && x >= 0.55 && x < 0.6) {
			return { type: 'text', value: 'a' };
		}

		if (depth > 3 || x < 0.4) {
			return { type: 'text', value: tokens(random, MARKDOWN_TOKENS, 4).join('') };
		}

		if (x < 0.5) {
			return { type: 'inlineCode', value: tokens(random, MARKDOWN_TOKENS, 3).join('') };
		}

		if (x < 0.55) {
			return { type: 'break' };
		}

		if (x < 0.6) {
			return {
				type: 'html',
				value: pick(random, ['<b>', '<!-- c -->', '<br>', '</i>', '<!--@b.co><b>-->', ...HTML_LINES]),
			};
		}

		if (x < 0.65) {
			const label = pick(random, LABELS);
			const reference = { identifier: identifier(label), label, referenceType: pick(random, REFERENCE_TYPES) };

			if (random() < 0.3) {
				return { type: 'imageReference', ...reference, alt: label };
			}

			return { type: 'linkReference', ...reference, children: [{ type: 'text', value: label }] };
		}

		if (x < 0.7) {
			const title = random() < 0.3 ? tokens(random, MARKDOWN_TOKENS, 3).join('') : null;

			if (random() < 0.3) {
				return { type: 'image', url: 'u', title, alt: tokens(random, MARKDOWN_TOKENS, 2).join('') };
			}

			return {
				type: 'link',
				url: pick(random, ['u', 'a b', '<x>', ')']),
				title,
				children: phrasing(random, depth + 1),
			};
		}

		return { type: pick(random, ['emphasis', 'strong', 'delete']), children: phrasing(random, depth + 1) };
	});
}

function flow(random: Random, depth: number): MdastNode[] {
	return Array.from({ length: 1 + Math.floor(random() * 3) }, (): MdastNode => {
		const x = random();

		if (depth > 2 || x < 0.4) {
			return { type: 'paragraph', children: phrasing(random, depth) };
		}

		if (x < 0.5) {
			return { type: 'heading', depth: 1 + Math.floor(random() * 6), children: phrasing(random, depth) };
		}

		if (x < 0.6) {
			return { type: 'code', lang: null, meta: null, value: tokens(random, MARKDOWN_TOKENS, 4).join('') };
		}

		if (x < 0.63) {
			return { type: 'thematicBreak' };
		}

		// A cell or row outside a table, as @picomark/browser/html makes for a lone `<td>` or `<tr>`.
		if (x < 0.65) {
			const cell = { type: 'tableCell', children: phrasing(random, depth) };

			return random() < 0.5 ? cell : { type: 'tableRow', children: [cell, { ...cell }] };
		}

		// Blocks directly in a table or row.
		if (x < 0.69) {
			const row = { type: 'tableRow', children: flow(random, depth + 1) };

			return { type: 'table', children: [row, ...flow(random, depth + 1), row] };
		}

		if (x < 0.75) {
			return { type: 'blockquote', children: flow(random, depth + 1) };
		}

		const items = Array.from({ length: 1 + Math.floor(random() * 3) }, () => ({
			type: 'listItem',
			spread: random() < 0.3,
			checked: pick(random, [null, null, true, false]),
			children: flow(random, depth + 1),
		}));

		return { type: 'list', ordered: random() < 0.4, start: 1, spread: random() < 0.3, children: items };
	});
}

// Labels for references and definitions in plugin-built trees: ones that only differ in case or whitespace, or that
// need escapes or character references. Each has a definition with its own URL, as the last children of the root.
const LABELS = [
	'a',
	'A',
	'a b',
	'a  b',
	'a\nb',
	'x ',
	' x',
	'<b>',
	'a]',
	'[a',
	'a\\',
	'&#97;',
	' ',
	'a:',
	'^a',
	'^b c',
];
const REFERENCE_TYPES = ['shortcut', 'collapsed', 'full'];
const identifier = (label: string) => normalizeLabel(label).toLowerCase();
const definitions = (): MdastNode[] =>
	LABELS.map((label, i) => ({
		type: 'definition',
		identifier: identifier(label),
		label,
		url: '/d' + i,
		title: null,
	}));

// What the round trip must not gain: HTML (whitespace collapsed), links and images with their titles, references by
// their definition's URL, definitions and frontmatter, and block and inline structure.
function inventory(tree: MdastNode): Map<string, number> {
	const counts = new Map<string, number>();
	const add = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
	// Parsing turns NUL into U+FFFD.
	const collapse = (value: unknown) => String(value).replaceAll('\0', '\uFFFD').replace(/\s+/g, ' ').trim();
	const nodes = walk(tree);
	const resolve = resolver(nodes);

	for (const node of nodes) {
		const type = node.type;

		if (type === 'html') {
			add('html:' + collapse(node.value));
		} else if (type === 'link' || type === 'image') {
			// As written in HTML, so `|` and the `%7C` that a table cell needs for it count as the same.
			add(type + ':' + normalizeUri(collapse(node.url)));

			if (node.title) {
				add('title:' + collapse(node.title));
			}
		} else if (type === 'linkReference' || type === 'imageReference') {
			const definition = resolve(node);

			if (definition) {
				add((type === 'linkReference' ? 'link:' : 'image:') + normalizeUri(collapse(definition.url)));
			}
		} else if (type === 'definition') {
			add('definition:' + node.url);
		} else if (type === 'yaml' || type === 'toml') {
			add('frontmatter:' + node.value);
		}

		if (STRUCTURE.has(type)) {
			add('node:' + type);
		}
	}

	return counts;
}

// Kinds whose count must not grow. Lists, inline code and HTML are left out: the writer may split or join them on
// purpose.
const STRUCTURE = new Set(['heading', 'blockquote', 'table', 'thematicBreak', 'footnoteDefinition', 'code', 'image']);

STRUCTURE.add('emphasis')
	.add('strong')
	.add('link')
	.add('delete')
	.add('footnoteReference')
	.add('linkReference')
	.add('imageReference');

const PHRASING_TYPES = new Set([
	'text',
	'emphasis',
	'strong',
	'delete',
	'inlineCode',
	'break',
	'link',
	'image',
	'linkReference',
	'imageReference',
	'footnoteReference',
	'html',
]);

// Where rows and cells go in a table, and elsewhere count as blocks.
const TABLE_PARENTS: Partial<Record<string, string>> = { tableRow: 'table', tableCell: 'tableRow' };

// The blocks in `node`, a table, and the rows and cells in its cells.
function tableBlocks(node: MdastNode): number {
	let count = 0;

	for (const child of node.children ?? []) {
		const parent = TABLE_PARENTS[child.type];

		count += Number(parent ? node.type !== parent : !PHRASING_TYPES.has(child.type)) + tableBlocks(child);
	}

	return count;
}

export function gained(before: MdastNode, after: MdastNode): string | undefined {
	const had = inventory(before);
	const extra: string[] = [];

	// Hard breaks in table cells are written as `<br>`, and so are the edges of blocks in them, two per block at most,
	// rows and cells in a cell included.
	const nodes = walk(before);
	const blocks = nodes.reduce((sum, node) => sum + (node.type === 'table' ? tableBlocks(node) : 0), 0);
	const breaks = nodes.filter((node) => node.type === 'break').length;

	had.set('html:<br>', (had.get('html:<br>') ?? 0) + breaks + 2 * blocks);

	for (const [key, count] of inventory(after)) {
		// picomark adds this comment on purpose, for a definition that can't be read back.
		if ((had.get(key) ?? 0) < count && key !== 'html:<!---->') {
			extra.push(key);
		}
	}

	return extra.length ? 'gained ' + extra.join(', ') : undefined;
}

function markdownCase(random: Random): Case {
	const options = styles(random);

	if (random() < 0.15) {
		options.gfm = false;
	}

	if (random() < 0.15) {
		options.frontmatter = false;
	}

	return { parts: tokens(random, MARKDOWN_TOKENS, 14), options };
}

function htmlCase(random: Random): Case {
	const parts: string[] = [];

	for (let i = Math.floor(random() * 3); i >= 0; i--) {
		html(random, 0, parts);
	}

	return { parts, options: random() < 0.5 ? {} : styles(random) };
}

const noop: Plugin = { name: 'noop', text() {} };

// What makes bare URLs and email addresses. Other parsers link them even though picomark escapes them.
const BARE_URL = /@|&#64;|www\.|:\/\//;

function remarkMdast(markdown: string, { gfm, frontmatter }: Record<string, unknown>): MdastNode {
	const parser = unified().use(remarkParse);

	if (gfm !== false) {
		parser.use(remarkGfm);
	}

	if (frontmatter !== false) {
		parser.use(remarkFrontmatter, ['yaml', 'toml']);
	}

	const tree = parser.parse(markdown) as MdastNode;

	for (const cell of walk(tree).filter((node) => node.type === 'tableCell')) {
		for (const node of walk(cell)) {
			if (node.type === 'html') {
				// In table cells, remark keeps the backslash of `\|`, unlike picomark and GitHub.
				node.value = String(node.value).replaceAll('\\|', '|');
			}
		}
	}

	return tree;
}

// What the plugins act on.
const PLUGIN_TOKENS = ['<!-- toc -->\n\n# a\n\n', '\n\n# contents\n\n# ', '\n\n## ', '\n===\n', '\n\n> [!NOTE]\n> '];

PLUGIN_TOKENS.push('\n\n:::note\n', '\n\n:::note[a]{title="b" onclick=c}\n', '\n\n:::note[', ']{title="', '"}\n');
PLUGIN_TOKENS.push('\n:::\n', '$', '\n$$\n', '<math>', '</math>', '\n```');
PLUGIN_TOKENS.push('\n\n:::note{title=\'" onclick="x\'}\n', '$a<b>$', '<math><mi onclick=x>a</mi></math>');

const withTitle = ({ attributes }: Directive) => ({ hName: 'div', hProperties: { title: attributes.title ?? '' } });

// Without `allowDangerousHtml`, it would escape `raw` nodes that must not be there.
const stringifier = unified().use(rehypeStringify, { allowDangerousHtml: true });
const hastToHtml = (tree: ReturnType<typeof markdownToHast>) => stringifier.stringify(tree as never);

const BLOCK_TAGS = 'blockquote|div|h[1-6]|hr|li|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul';
const SPACE_NEXT_TO_BLOCKS = new RegExp(String.raw`[ \t\n]*(</?(?:${BLOCK_TAGS})(?: [^<>]*)?>)[ \t\n]*`, 'g');

// HTML without what differs between markdownToHtml and rehype-stringify, but renders the same.
export const sameSpelling = (output: string): string =>
	output
		// Only in tags: text can have ` />` too.
		.replaceAll(/(<[\w-]+(?: [\w:-]+(?:="[^"]*")?)*) \/>/g, '$1>')
		// Only markdownToHtml escapes `<` in attributes.
		.replaceAll(/<(?:a|code|img)(?: [\w-]+="[^"]*")+/g, (tag) => tag.replaceAll('&lt;', '<'))
		.replaceAll('&#x3C;', '&lt;')
		.replaceAll('&#x26;', '&amp;')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll(/&#x(\w+);/g, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
		.replaceAll('\0', '\uFFFD')
		// markdownToHast drops spaces around line endings in text, but not in code blocks.
		.replaceAll(/<pre><code.*?<\/code><\/pre>|[ \t]*([\r\n])[ \t]*/gs, (all, ending) => ending ?? all)
		.replaceAll(SPACE_NEXT_TO_BLOCKS, '$1')
		.trim();

// Math, directives and CJK emphasis, and what they're made of.
const syntax = [math(), directives(), cjk()];
const SYNTAX = [
	'$',
	'$',
	'$$',
	'$a$',
	'$<b>$',
	'$$ m\n<b>\n$$\n',
	'\n$$\n',
	':::',
	'\n:::\n',
	':::a\n',
	'::::b{#c d="&#34;e"}\n',
	':::a[',
	']\n',
	']{b}\n',
	'\n:::a[$]$ `[`]\n',
	'[`]`](u)',
	'{',
	'}',
	':',
	'::a[b]',
	':a',
	'\\$',
	'\\:::',
	'- :::a\n  ',
	'&#36;',
	'&#58;',
	'&#58;::a\n',
	'\n&#36;$\n',
	'<b title="\n:::\n">',
	'<b title="]">',
	'<b title="\n$$\n">',
	'\n   ::::\n',
	'\n\t:::::\n',
	'\n    :::: \n',
	'\n- ```\n  \t::::\n',
	'\n:::::a\n- ',
	'漢',
	'「',
	'。',
	'漢**「a」**漢',
];

const SYNTAX_TOKENS = [...MARKDOWN_TOKENS, ...SYNTAX, ...SYNTAX, ...SYNTAX, ...SYNTAX];

// MathML formulas, whole and in parts, and text that only looks like them.
const MATHML = [
	'<math>',
	'<math>',
	'</math>',
	'</math>',
	'<math display="block">\n',
	'<math><mo>*</mo></math>',
	'<math>\n\n*a*\n\n</math>',
	'<math/>',
	'<math',
	'</math\n>',
	'</MATH >',
	'<math-field>',
	'&lt;math>',
	'&lt;/math>',
	'`<math>`',
	'<!-- <math> -->',
	'<mi>a_1</mi>',
	'<mo>*</mo>',
	'<mo>_</mo>',
	'<annotation>\\{ `b` [c](d) \\\\</annotation>',
	'<div>\n<math>\n',
	'<table>\n<tr><td>',
	'</td></tr>\n</table>\n',
	'\n\n',
	'\n# ',
];
const MATHML_TOKENS = [...MARKDOWN_TOKENS, ...SYNTAX, ...MATHML, ...MATHML, ...MATHML, ...MATHML, ...MATHML, ...MATHML];

// The last `<math>` of HTML, if no other one and no `</math>` follows it.
const UNFINISHED = /<math(?:[\s>]|$)(?![^]*<\/?math[\s>])/i;

const HTML_BLOCK_PARENTS = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition']);

// Documents with an unfinished formula that markdownToMarkdown is known to change.
function changesFormula(input: string, tree: MdastNode): boolean {
	return walk(tree).some(({ type, children = [] }) => {
		const unfinished = children.filter((child) => child.type === 'html' && UNFINISHED.test(String(child.value)));

		// An end tag further down, also as text, can end a `<math>` that an HTML block only mentions, or not, depending on how
		// it's written.
		return HTML_BLOCK_PARENTS.has(type)
			? unfinished.some(({ position }) => /\/math/i.test(input.slice(position!.end.offset)))
			: // The `#` reads as the end of an ATX heading.
				type === 'heading' && String(unfinished.at(-1)?.value).endsWith('#');
	});
}

// In text, a formula is one node up to its first `</math>`, or to the end.
const cutsFormula = (tree: MdastNode) =>
	walk(tree).some(
		({ type, children = [] }) =>
			!HTML_BLOCK_PARENTS.has(type) &&
			children.some((node, i) => {
				const value = String(node.value);

				if (node.type !== 'html' || !/^<math[\s>](?![^]*\/>$)/i.test(value)) {
					return false;
				}

				const end = /<\/math\s*>([^]*)/i.exec(value);

				return end ? end[1] !== '' : i < children.length - 1;
			}),
	);

// The rest of a `math` tag that isn't self-closing.
const TAG_REST = String.raw`(?=[\s/>])(?![^<>]*/>)`;
// A formula that an HTML block keeps whole, without another `<math>` in it.
const BLOCK_FORMULA = new RegExp(
	String.raw`(?<!\\)<math${TAG_REST}(?:(?!(?<!\\)</?math${TAG_REST})[^])*(?<!\\)</math${TAG_REST}`,
	'gi',
);
// A blank line in a tag can end the block before the tag's own end, so such a tag may count or not.
const BLANK_IN_TAG = /<\/?math(?=\s)[^<>]*\n[ \t]*\n/i;

// HTML blocks that a blank line ends should end at the first one that isn't in a formula.
const cutsHtmlBlock = (input: string, tree: MdastNode) =>
	tree.children!.some(({ type, value, position }) => {
		if (type !== 'html' || /^\s*<(?:[!?]|(?:pre|script|style|textarea)[\s>])/i.test(String(value))) {
			return false;
		}

		const rest = input.slice(position!.start.offset).replaceAll(/\r\n?/g, '\n');

		if (BLANK_IN_TAG.test(rest)) {
			return false;
		}

		const end = rest.replaceAll(BLOCK_FORMULA, (formula) => 'x'.repeat(formula.length)).search(/\n[ \t]*(?:\n|$)/);

		return collapse(rest.slice(0, end === -1 ? undefined : end)) !== collapse(String(value));
	});

// Headings whose formulas have no Markdown and no references other than the three that headingText decodes. A `<` on
// its own never comes before a letter.
const HEADING_PARTS = [
	'a',
	' b ',
	'<math>',
	'<math display="block" alttext="a > b">',
	'</math>',
	'<mi>x</mi>',
	'<mo>+</mo>',
	'<mo><</mo>',
	'<mtext>a_1 < 2</mtext>',
	'&lt;',
	'&gt;',
	'&amp;',
	'<!-- <mi>x</mi> -->',
	'<b>',
];

const collapse = (text: string) => text.replaceAll(/\s+/g, ' ').replaceAll('\0', '\uFFFD').trim();

// Math, directives and MathML, with the text of labels. Whitespace is collapsed, as math and labels can trade line
// endings and hard breaks for spaces, and NUL parses as U+FFFD.
const syntaxNodes = (tree: MdastNode) =>
	walk(tree)
		.filter(
			({ type, value }) =>
				type === 'containerDirective' ||
				type === 'math' ||
				(type === 'inlineMath' && value) ||
				(type === 'html' && /<math[\s>]/i.test(String(value).trim())),
		)
		.map((node) => {
			const { type, value, meta, name, attributes } = node;
			const content = node.children?.find((child) => child.data?.directiveLabel);
			const text =
				content &&
				walk(content).map((child) => {
					if (child.type === 'html') {
						return '';
					}

					return child.value ?? child.alt ?? (child.type === 'break' ? ' ' : '');
				});

			return JSON.stringify([type, value, meta, name, attributes, text?.join('')], (_, field) =>
				typeof field === 'string' ? collapse(field) : field,
			);
		})
		.join('\n');

// What `output` as Markdown gained over `before`, or which math and directives it changed.
function changedSyntax(
	before: MdastNode,
	output: string,
	options: object,
	plugins: Syntax[] = syntax,
): { problem: string; output: string } | undefined {
	const after = markdownToMdast(output, { ...options, syntax: plugins });
	const nodes = syntaxNodes(before);
	const problem = gained(before, after) ?? (nodes === syntaxNodes(after) ? undefined : 'changed ' + nodes);

	// Comments pair the brackets in labels.
	return problem && !/^gained (?:html:<!--[[\]]+-->(?:, )?)+$/.test(problem) ? { problem, output } : undefined;
}

// Puts math and directives in a tree of `flow`. Tables stay as they are, as blocks in their cells give way to text.
function addSyntax(random: Random, node: MdastNode): MdastNode {
	const x = random();
	const value = () => tokens(random, SYNTAX_TOKENS, 4).join('');

	if (node.type === 'table' || node.type === 'tableRow' || node.type === 'tableCell') {
		return node;
	}

	if (node.type === 'code' && x < 0.5) {
		return { type: 'math', meta: x < 0.1 ? value().replaceAll(/^\s+|[\r\n]/g, '') || null : null, value: value() };
	}

	if (node.type === 'code') {
		return { ...node, value: value() };
	}

	if ((node.type === 'text' && x < 0.3) || node.type === 'inlineCode') {
		return { type: 'inlineMath', value: value() };
	}

	if (node.type === 'text') {
		return { type: 'text', value: value() };
	}

	const children = node.children?.map((child) => addSyntax(random, child));

	if (node.type !== 'blockquote' || x < 0.3) {
		return children ? { ...node, children } : node;
	}

	const attributes = x < 0.5 ? { class: value(), 'data-x': value() } : {};

	if (x < 0.8) {
		const content = phrasing(random, 2).map((child) => addSyntax(random, child));

		// Without references, as ones that can't find their definition become other text.
		if (!JSON.stringify(content).includes('Reference"')) {
			children!.unshift({ type: 'paragraph', data: { directiveLabel: true }, children: content });
		}
	}

	return { type: 'containerDirective', name: 'a', attributes, children };
}

// Edits of plugins, each to one node that has children.
const EDITS: Record<string, (node: NodeView, ctx: Context, content: Content) => void> = {
	// As the plugin docs describe for elements around other nodes.
	wrap: (node, ctx) => ctx.replace(node, { type: 'blockquote', data: { hName: 'tfoot' }, children: [node] }),
	link: (node, ctx) =>
		ctx.replace(node, { type: 'paragraph', children: [{ type: 'link', url: '/u', children: [node] }] }),
	append: (node, ctx, content) => ctx.append(node, content),
	insert: (node, ctx, content) => ctx.insertBefore(node, content),
	remove: (node, ctx) => ctx.remove(node),
	attribute: (node, ctx) => setOneAttribute(node, ctx, 'id', 'x'),
	class: (node, ctx) => setOneAttribute(node, ctx, 'class', 'x'),
	taskClass: (node, ctx) => node.type === 'listItem' && setOneAttribute(node, ctx, 'class', 'x task-list-item'),
};

// `id` or `class`, not both, as markdownToHtml and markdownToHast can write them in a different order.
function setOneAttribute(node: NodeView, ctx: Context, name: 'id' | 'class', value: string): void {
	const other = name === 'id' ? 'class' : 'id';

	if (node.type !== 'footnoteDefinition' && ctx.getAttribute(node, other) === undefined) {
		ctx.setAttribute(node, name, value);
	}
}

type NodeEdit = { action: string; content: Content };
type FieldEdit = { type: NodeView['type']; field: string; value: unknown };

const text = (random: Random) => tokens(random, MARKDOWN_TOKENS, 3).join('');
const url = (random: Random) => pick(random, ['javascript:x', '/u"<b>', text(random)]);

// Fields that `ctx.set` changes, with a value for each.
const FIELDS: [FieldEdit['type'], string, (random: Random) => unknown][] = [
	['text', 'value', text],
	['inlineCode', 'value', text],
	['code', 'value', text],
	['html', 'value', text],
	['link', 'url', url],
	['link', 'title', text],
	['image', 'url', url],
	['image', 'title', text],
	['image', 'alt', text],
	['definition', 'url', url],
	['definition', 'title', text],
	['code', 'lang', text],
	['heading', 'depth', (random) => 1 + Math.floor(random() * 6)],
	['listItem', 'checked', (random) => pick(random, [null, true, false])],
	['listItem', 'hName', () => 'div'],
	['blockquote', 'hName', () => 'section'],
	['emphasis', 'hName', () => 'span'],
];

function fieldEdit(random: Random): FieldEdit {
	const [type, field, value] = pick(random, FIELDS);

	return { type, field, value: value(random) };
}

// What random tokens rarely make.
const EDIT_TOKENS = ['\n\n| a | b | c |\n| - | :-: | -: |\n| d | e | f |\n| g |\n\n', '\n\n- [x] a\n- b\n\n'];

EDIT_TOKENS.push('*a*', '![a\\\nb `c\nd`](u)', '\n\n```\n\n```\n\n');

// Where markdownToHtml and markdownToHast differ on purpose, by name. Each plugin changes only the nodes that would show
// the difference. The edits don't make the other differences: `hName: 'p'`, and inline nodes next to blocks.
const KEPT_DIFFERENCES: Plugin[] = [
	{
		name: 'nodes in rows that are not cells, which only markdownToHast makes cells of',
		tableRow(row, ctx) {
			for (const node of row.children) {
				if (node.type !== 'tableCell') {
					ctx.replace(node, { type: 'tableCell', children: [node] });
				}
			}
		},
	},
	{
		name: 'comments, which only markdownToHtml counts as content',
		html: (node, ctx) => void (htmlText(node.value).trim() === '' && ctx.remove(node)),
	},
];

export const fuzzers: Record<string, Fuzzer> = {
	/** markdownToMarkdown of Markdown with random style options. */
	markdown: {
		testCount: 2500,
		campaignCount: 100_000,
		generate: markdownCase,
		check(input, options) {
			const tree = {
				gfm: options.gfm as boolean | undefined,
				frontmatter: options.frontmatter as boolean | undefined,
			};
			const output = markdownToMarkdown(input, options as MarkdownToMarkdownOptions);
			const problem = gained(markdownToMdast(input, tree), markdownToMdast(output, tree));

			return problem ? { problem, output } : undefined;
		},
	},
	/** markdownToMarkdown of Markdown, read by remark. */
	remark: {
		testCount: 500,
		campaignCount: 10_000,
		generate(random) {
			const { parts, options } = markdownCase(random);

			return { parts: parts.filter((part) => !BARE_URL.test(part)), options };
		},
		check(input, options) {
			// remark doesn't end a CDATA block here, against the spec.
			if (input.includes(']]]>')) {
				return undefined;
			}

			const output = markdownToMarkdown(input, options as MarkdownToMarkdownOptions);
			const tree = {
				gfm: options.gfm as boolean | undefined,
				frontmatter: options.frontmatter as boolean | undefined,
			};
			const problem = gained(markdownToMdast(input, tree), remarkMdast(output, options));

			return problem ? { problem, output } : undefined;
		},
	},
	/** htmlToMarkdown of HTML. */
	html: {
		testCount: 1500,
		campaignCount: 40_000,
		generate: htmlCase,
		check(input, options) {
			const output = htmlToMarkdown(input, options);
			const problem = gained(htmlToMdast(input, { ...options, position: false }), markdownToMdast(output));

			return problem ? { problem, output } : undefined;
		},
	},
	/**
	 * markdownToMarkdown of plugin-built trees, in the shapes the writer promises to handle. The input is the tree's
	 * JSON.
	 */
	trees: {
		testCount: 400,
		campaignCount: 20_000,
		generate: (random) => ({
			parts: [JSON.stringify({ type: 'root', children: [...flow(random, 0), ...definitions()] })],
			options: styles(random),
		}),
		check(input, options) {
			const tree = JSON.parse(input) as MdastNode;
			const plugin: Plugin = { name: 'tree', root: (root, ctx) => ctx.replace(root.children[0], tree.children!) };
			const output = markdownToMarkdown('x', { ...options, plugins: [plugin] });
			const problem = gained(tree, markdownToMdast(output));

			return problem ? { problem, output } : undefined;
		},
	},
	/** markdownToHtml directly and through the plugin path, which must agree. */
	paths: {
		testCount: 1500,
		campaignCount: 100_000,
		generate: (random) => {
			const { parts, options } = markdownCase(random);

			if (random() < 0.2) {
				options.tagFilter = true;
			}

			if (random() < 0.5) {
				options.allowDangerousHtml = true;
			}

			return { parts, options };
		},
		check(input, options) {
			const direct = markdownToHtml(input, options);
			const plugins = markdownToHtml(input, { ...options, plugins: [noop] });

			if (direct !== plugins) {
				return { problem: 'the plugin path differs', output: plugins };
			}

			return repeatsIds(direct) ? { problem: 'repeated ids', output: direct } : undefined;
		},
	},
	/** markdownToHtml and markdownToHast render the same after plugins edited the tree, apart from KEPT_DIFFERENCES. */
	edits: {
		testCount: 1500,
		campaignCount: 40_000,
		generate: (random) => ({
			parts: tokens(random, [...MARKDOWN_TOKENS, ...Array.from({ length: 20 }, () => EDIT_TOKENS).flat()], 8),
			options: {
				allowDangerousHtml: random() < 0.3,
				edits: Array.from({ length: Math.floor(random() * 3) }, () => ({
					at: random(),
					...(random() < 0.3
						? fieldEdit(random)
						: { action: pick(random, Object.keys(EDITS)), content: flow(random, 1) }),
				})),
			},
		}),
		check(input, { allowDangerousHtml, edits }) {
			const edit: Plugin = {
				name: 'edits',
				before(root, ctx) {
					for (const { at, ...change } of edits as ({ at: number } & (NodeEdit | FieldEdit))[]) {
						const nodes = [...ctx.descendants(root)].filter((node) =>
							'field' in change ? node.type === change.type : node.children.length > 0,
						);
						const node = nodes[Math.floor(at * nodes.length)];

						if (!node) {
							continue;
						}

						if ('field' in change) {
							ctx.set(node, change.field as never, change.value as never);
						} else {
							EDITS[change.action](node, ctx, change.content);
						}
					}
				},
			};
			const options = { allowDangerousHtml: allowDangerousHtml as boolean, plugins: [edit, ...KEPT_DIFFERENCES] };
			const output = sameSpelling(markdownToHtml(input, options));
			const hast = sameSpelling(hastToHtml(markdownToHast(input, options)));

			return output === hast ? undefined : { problem: 'hast differs: ' + hast, output };
		},
	},
	/**
	 * markdownToHtml keeps its structure: only its own elements and attributes, and the URLs, titles and classes of the
	 * tree.
	 */
	escape: {
		testCount: 1500,
		campaignCount: 40_000,
		generate: (random) => {
			// Inject into an already parsed tree: Markdown can't express multiline HTML directly in ATX headings or cells.
			if (random() < 0.2) {
				const input = pick(random, [
					'p <i>',
					'# p <i>',
					'| p <i> |\n| - |',
					'> - p <i>',
					'[^n]: p <i>\n\n[^n]',
					'[*p <i>*](u)',
				]);
				const line = pick(random, [...MARKDOWN_TOKENS, 'class=x', ':-:', '_ok', '   ']);
				const ending = pick(random, ['\n', '\r', '\r\n']);
				const body = 'a' + ending + line.replace(/["|]/g, '') + ending + 'b';
				const value = pick(random, ['<i title="' + body + '">', '<!-- ' + body.replaceAll('-->', '') + ' -->']);

				return { parts: [input.replace('<i>', '<i> &lt;x-probe&gt;')], options: { value } };
			}

			const parts = tokens(random, [...MARKDOWN_TOKENS, ...ESCAPE, ...ESCAPE], 12);
			const options: Record<string, unknown> = {};

			if (random() < 0.2) {
				options.gfm = false;
			}

			if (random() < 0.2) {
				options.tagFilter = true;
			}

			if (random() < 0.5) {
				options.allowDangerousHtml = true;
			}

			return { parts, options };
		},
		check(input, options) {
			if (typeof options.value === 'string') {
				const value = options.value;
				const plugin: Plugin = { name: 'html', html: (node, ctx) => ctx.set(node, 'value', value) };
				const plugins = [plugin];
				const tree = markdownToMdast(input, { plugins });
				const output = markdownToMarkdown(input, { plugins });
				const problem = gained(tree, markdownToMdast(output));

				return problem ? { problem, output } : undefined;
			}

			const rendered = markdownToHtml(input, options);
			// The plugin path has escaping of its own.
			const plugins = markdownToHtml(input, { ...options, plugins: [noop] });

			if (plugins !== rendered) {
				return { problem: 'escaping: the plugin path differs', output: plugins };
			}

			const tree = markdownToMdast(input, { gfm: options.gfm as boolean | undefined });
			const problem = checkEscaping(rendered, tree, options.allowDangerousHtml === true);

			if (problem) {
				return { problem: 'escaping: ' + problem, output: rendered };
			}

			const output = hastToHtml(markdownToHast(input, { gfm: options.gfm as boolean | undefined }));
			const hastProblem = checkEscaping(output, tree, false);

			return hastProblem ? { problem: 'hast escaping: ' + hastProblem, output } : undefined;
		},
	},
	/** With all first-party plugins, the HTML and hast of any document are safe to add to a page. */
	safePlugins: {
		testCount: 1000,
		campaignCount: 20_000,
		generate: (random) => ({
			parts: tokens(random, [...MARKDOWN_TOKENS, ...ESCAPE, ...ESCAPE, ...PLUGIN_TOKENS, ...PLUGIN_TOKENS], 12),
			options: { behavior: pick(random, ['prepend', 'append', 'wrap']), wrap: random() < 0.5 },
		}),
		check(input, { behavior, wrap }) {
			const options = {
				plugins: [
					alerts(),
					toc({ heading: 'contents' }),
					headingIds({ autolink: { behavior: behavior as 'wrap' } }),
					externalLinks({ target: '_blank' }),
					highlight({ wrap: wrap as boolean, highlight: (code) => `<span>${escapeHtml(code)}</span>` }),
				],
				syntax: [math(), mathml(), directives({ html: withTitle })],
			};

			for (const output of [markdownToHtml(input, options), hastToHtml(markdownToHast(input, options))]) {
				const problem = checkSafe(output);

				if (problem) {
					return { problem: 'unsafe: ' + problem, output };
				}
			}

			return undefined;
		},
	},
	/** markdownToMarkdown is idempotent: writing its output again with the same options changes nothing. */
	idempotent: {
		testCount: 500,
		campaignCount: 50_000,
		generate: markdownCase,
		check(input, options) {
			const once = markdownToMarkdown(input, options as MarkdownToMarkdownOptions);
			const twice = markdownToMarkdown(once, options as MarkdownToMarkdownOptions);

			return twice === once ? undefined : { problem: 'changed by a second pass', output: twice };
		},
	},
	/**
	 * `\r\n` and `\r` parse as `\n` does: the same mdast apart from offsets, and the same HTML. Tree values and HTML
	 * write every line ending as `\n`.
	 */
	lineEndings: {
		testCount: 1500,
		campaignCount: 60_000,
		generate: (random) => {
			const { parts, options } = markdownCase(random);

			return { parts, options: { gfm: options.gfm, frontmatter: options.frontmatter } };
		},
		check(input, options) {
			const lf = input.replace(/\r\n?/g, '\n');
			const tree = withoutOffsets(markdownToMdast(lf, options));
			const rendered = markdownToHtml(lf, options);

			for (const ending of ['\r\n', '\r']) {
				const other = lf.replaceAll('\n', ending);
				const otherTree = withoutOffsets(markdownToMdast(other, options));

				if (otherTree !== tree) {
					return { problem: `mdast differs with ${JSON.stringify(ending)}`, output: otherTree };
				}

				const otherHtml = markdownToHtml(other, options);

				if (otherHtml !== rendered) {
					return { problem: `html differs with ${JSON.stringify(ending)}`, output: otherHtml };
				}
			}

			return undefined;
		},
	},
	/** mdast positions agree with the source (see positions.ts). */
	positions: {
		testCount: 2500,
		campaignCount: 300_000,
		generate: markdownCase,
		check(input, options) {
			const tree = markdownToMdast(input, {
				gfm: options.gfm as boolean | undefined,
				frontmatter: options.frontmatter as boolean | undefined,
			});
			const problem = checkPositions(input, tree);

			return problem ? { problem, output: JSON.stringify(tree) } : undefined;
		},
	},
	/** Math and directives: both paths of markdownToHtml agree, and markdownToMarkdown keeps them and is idempotent. */
	syntax: {
		testCount: 1500,
		campaignCount: 50_000,
		generate(random) {
			const parts = tokens(random, SYNTAX_TOKENS, 14);

			if (random() < 0.3) {
				const content = tokens(random, SYNTAX_TOKENS, 5).filter((part) => !/[\r\n]/.test(part));

				parts.splice(Math.floor(random() * parts.length), 0, '\n\n:::a[', ...content, ']\n');
			}

			return { ...markdownCase(random), parts };
		},
		check(input, options) {
			const tree = {
				gfm: options.gfm as boolean | undefined,
				frontmatter: options.frontmatter as boolean | undefined,
			};
			const direct = markdownToHtml(input, { ...tree, syntax });

			if (markdownToHtml(input, { ...tree, syntax, plugins: [noop] }) !== direct) {
				return { problem: 'the plugin path differs', output: direct };
			}

			const output = markdownToMarkdown(input, { ...options, syntax });

			// Whitespace next to a comment that pairs brackets needs no encoding the second time.
			if (!/<!--[[\]]+-->/.test(output) && markdownToMarkdown(output, { ...options, syntax }) !== output) {
				return { problem: 'written differently by a second pass', output };
			}

			return changedSyntax(markdownToMdast(input, { ...tree, syntax }), output, tree);
		},
	},
	/** Math and directives from plugins, with any values. */
	syntaxTrees: {
		testCount: 400,
		campaignCount: 20_000,
		generate: (random) => ({
			parts: [
				JSON.stringify({
					type: 'root',
					children: [...flow(random, 0).map((node) => addSyntax(random, node)), ...definitions()],
				}),
			],
			options: styles(random),
		}),
		check(input, options) {
			const tree = JSON.parse(input) as MdastNode;
			const plugin: Plugin = { name: 'tree', root: (root, ctx) => ctx.replace(root.children[0], tree.children!) };

			return changedSyntax(tree, markdownToMarkdown('x', { ...options, syntax, plugins: [plugin] }), {});
		},
	},
	/** Text in HTML never becomes math or directives. */
	syntaxHtml: {
		testCount: 1000,
		campaignCount: 40_000,
		generate(random) {
			const { parts, options } = htmlCase(random);

			return {
				parts: parts.flatMap((part) => (random() < 0.3 ? [part, pick(random, SYNTAX)] : [part])),
				options,
			};
		},
		check: (input, options) =>
			changedSyntax(htmlToMdast(input, { position: false }), htmlToMarkdown(input, { ...options, syntax }), {}),
	},
	/**
	 * MathML, alone or with math: all paths of markdownToHtml agree, no HTML gets through by default, and
	 * markdownToMarkdown keeps formulas and is idempotent.
	 */
	mathml: {
		testCount: 1500,
		campaignCount: 20_000,
		generate: (random) => ({
			parts: tokens(random, MATHML_TOKENS, 14),
			options: { ...markdownCase(random).options, math: random() < 0.5 },
		}),
		check(input, { math: withMath, ...options }) {
			const plugins = withMath ? [math(), mathml()] : [mathml()];
			const tree = {
				gfm: options.gfm as boolean | undefined,
				frontmatter: options.frontmatter as boolean | undefined,
				syntax: plugins,
			};
			const mdast = markdownToMdast(input, tree);

			if (cutsFormula(mdast) || cutsHtmlBlock(input, mdast)) {
				return { problem: 'a formula or an HTML block ends in the wrong place' };
			}

			for (const allowDangerousHtml of [false, true]) {
				const direct = markdownToHtml(input, { ...tree, allowDangerousHtml });

				if (liteToHtml(input, { ...tree, allowDangerousHtml }) !== direct) {
					return { problem: 'lite differs', output: direct };
				}

				if (markdownToHtml(input, { ...tree, allowDangerousHtml, plugins: [noop] }) !== direct) {
					return { problem: 'the plugin path differs', output: direct };
				}
			}

			const problem = checkEscaping(markdownToHtml(input, tree), mdast, false);

			if (problem) {
				return { problem: 'escaping: ' + problem };
			}

			if (changesFormula(input, mdast)) {
				return undefined;
			}

			const output = markdownToMarkdown(input, { ...options, syntax: plugins });

			if (markdownToMarkdown(output, { ...options, syntax: plugins }) !== output) {
				return { problem: 'written differently by a second pass', output };
			}

			return changedSyntax(mdast, output, tree, plugins);
		},
	},
	/** The text of a heading, for IDs and tables of contents, is the same with and without `mathml`. */
	mathmlHeadings: {
		testCount: 1000,
		campaignCount: 100_000,
		generate: (random) => ({ parts: ['# ', ...tokens(random, HEADING_PARTS, 10)], options: {} }),
		check(input) {
			const texts: string[] = [];
			const plugins: Plugin[] = [{ name: 'text', heading: (node) => void texts.push(headingText(node)) }];

			markdownToHtml(input, { plugins });
			markdownToHtml(input, { plugins, syntax: [mathml()] });

			return texts[0] === texts[1] ? undefined : { problem: 'heading text differs', output: texts.join('\n') };
		},
	},
	/** Every entry point on hostile strings: only the documented `RangeError` may be thrown. */
	exceptions: {
		testCount: 300,
		campaignCount: 10_000,
		generate: (random) => {
			const parts = tokens(random, [...MARKDOWN_TOKENS, ...HOSTILE], 10);

			return { parts, options: { ...styles(random), gfm: random() < 0.8, frontmatter: random() < 0.8 } };
		},
		check(input, options) {
			const tree = { gfm: options.gfm as boolean, frontmatter: options.frontmatter as boolean };

			markdownToHtml(input, { ...tree, tagFilter: true });
			markdownToHtml(input, { ...tree, plugins: [noop] });
			markdownToHtml(input, { ...tree, allowDangerousHtml: true, tagFilter: true });
			markdownToMdast(input, tree);
			markdownToHast(input, tree);
			markdownToHast(input, { ...tree, allowDangerousHtml: true });
			markdownToMarkdown(input, options as MarkdownToMarkdownOptions);
			htmlToMarkdown(input, options);
			htmlToMdast(input);

			return undefined;
		},
	},
};

/** Whether `output` has an id twice. Footnotes make ids, which must not repeat. */
export function repeatsIds(output: string): boolean {
	const ids = [...output.matchAll(/ id="([^"]*)"/g)].map((match) => match[1]);

	return new Set(ids).size !== ids.length;
}

// The tree as JSON without offsets, which differ with the length of the line endings.
const withoutOffsets = (tree: MdastNode) =>
	JSON.stringify(tree, (key, value) => (key === 'offset' ? undefined : value));

// Destinations, titles, alt text, info strings, footnote labels, headings and autolinks with the characters that
// HTML attributes and text need escaped.
const ESCAPE = ['[t](<a"b\'c>&<>`>)', '[t](u "a\\"b\'&<>`&#34;")', "[t](u 'x\"y&quot;')", '![a"\'<>&](u "t\'&lt;")'];

ESCAPE.push('[r]\n\n[r]: <"><&> \'"&<>\'\n\n', '~~~ a"\'<>&`\nx\n~~~\n', '``` a&#34;b&lt;\nx\n```\n', '[^"><&\']');
ESCAPE.push('[^"><&\']: n\n\n', '# "<>&\'\n', '<http://a.co/"\'<>&>', '<a"b@c.de>', 'www.a.co/"\'&lt;', '\0', '&#0;');
ESCAPE.push('<http://a.co/"\'&`>', "<a'b&c@d.ef>", '<mailto:a"b&c>', "<x:&quot;'&amp;>", '[^&]', '[^&]: n\n\n');
ESCAPE.push(
	'![<b title="x" onerror="y">](u)',
	'<br>',
	'<br onclick=x>',
	'<br\u00a0>',
	'<!-- ',
	' -->',
	'<script>',
	'</div>',
);
ESCAPE.push(
	'[t](JavaScript:x)',
	'![t](data:text/html,x)',
	'[t](javascript&colon;x)',
	'<vbscript:x>',
	'[r]: file:///x\n\n',
	'[t](java&#9;script:x)',
	'[t](&#32;javascript:x)',
	'![t](data:image/svg+xml,x)',
);
ESCAPE.push('[t](a&#10;b)', '[t]("&#x22;" "")', '![\n](u)', '![a[^&]](u)', '- [x] t\n', '| a |\n| :-: |\n| "<> |\n');

const HOSTILE = ['\ud800', '\udc00', '\uFFFF', '\uFFFE', '%zz', 'İ', 'ı', 'ß', '__proto__', 'constructor'];

HOSTILE.push('[__proto__]: /u', '[^__proto__]', '[^constructor]: x', '<a id=constructor>');
HOSTILE.push("<base href='http://[::1'>", "<a href='http://[x'>", "<base href='https://a.b/c/'>");
HOSTILE.push('<td colspan=99999999999>', '<ol start=99999999999999999999>', '[a](\ud800)', '<a href="\udc00">');

function run(fuzzer: Fuzzer, input: string, options: Record<string, unknown>) {
	try {
		return fuzzer.check(input, options);
	} catch (error) {
		if (isLimitError(error)) {
			return undefined;
		}

		return { problem: 'throws ' + String(error) };
	}
}

// Drops parts while the same kind of problem remains. Inputs of one part, such as a tree's JSON, stay as they are.
function minimize(fuzzer: Fuzzer, parts: string[], options: Record<string, unknown>, kind: string): string {
	let current = parts;

	for (let changed = true; changed;) {
		changed = false;

		for (let i = 0; i < current.length && current.length > 1; i++) {
			const shorter = current.slice(0, i).concat(current.slice(i + 1));

			if (run(fuzzer, shorter.join(''), options)?.problem.split(' ')[0] === kind) {
				current = shorter;
				changed = true;
				i--;
			}
		}
	}

	return current.join('');
}

/** Runs `count` inputs of `name` from `seed` and returns the failures, minimized unless `fast`. */
export function fuzz(name: string, seed: number, count: number, fast = false): (Failure & { index: number })[] {
	const fuzzer = fuzzers[name];
	const random = rng(seed);
	const failures: (Failure & { index: number })[] = [];

	for (let index = 0; index < count; index++) {
		const { parts, options } = fuzzer.generate(random);
		const result = run(fuzzer, parts.join(''), options);

		if (!result) {
			continue;
		}

		const kind = result.problem.split(' ')[0];
		const input = fast ? parts.join('') : minimize(fuzzer, parts, options, kind);

		failures.push({ index, input, options, ...(run(fuzzer, input, options) ?? result) });
	}

	return failures;
}
