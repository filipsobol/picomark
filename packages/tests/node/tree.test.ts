import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { describe, expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import * as arena from '../../core/src/tree/arena.ts';
import { parse } from '../../core/src/tree/build.ts';
import { toMdast } from '../../core/src/tree/mdast.ts';
import { examples, fixtures, noop, plain, renderBoth } from './helpers.ts';
import type { Content, Context, HastNode, MdastNode, NodeView, Plugin, Visitor } from '@picomark/node';

const parser = unified().use(remarkParse).use(remarkGfm);
const toRemarkHast = unified().use(remarkRehype, { allowDangerousHtml: true });
const stringify = unified().use(rehypeStringify, { allowDangerousHtml: true });

type Type = NodeView['type'];

const edit = <T extends Type>(type: T, visit: Visitor<T>) => ({ name: 'edit', [type]: visit }) as Plugin;
const set = (type: Type, field: string, value: unknown) =>
	edit(type, (node, ctx) => ctx.set(node, field as 'value', value as string));

const AFTER_BREAKS = 'a\\\n[  b](u) a\\\n[*b*](u) a\\\n![  b](u)';
const IMAGE_BREAKS = '![`a\nb` c\\\nd e[^1]](u)\n\n[^1]: n';
const BLANK_CODE = '```\n\n```';
const inputs = [
	...fixtures,
	...['spec.json', 'gfm-spec.json', 'footnotes.json'].flatMap(examples),
	...[AFTER_BREAKS, IMAGE_BREAKS, BLANK_CODE, 'x[^1]\n\n[^1]: a\n\n    [c]: /u\n', '- [ ] a\n- b'].map(
		(markdown) => ({ name: JSON.stringify(markdown), markdown }),
	),
];

// Inputs whose trees differ from remark's, by kind of difference.
const REMARK_DIFFERENCES = new Set([
	// GFM: `mailto:` and `xmpp:` autolinks, which remark doesn't support.
	'gfm-spec.json 633',
	'gfm-spec.json 634',
	'gfm-spec.json 635',
	// Trees: blocks end at their last line with content, setext headings start after definitions, and every autolink has a
	// position.
	'spec.json 117',
	'spec.json 215',
	'spec.json 260',
	'spec.json 606',
	'footnotes.json 11',
	// Trees: labels have no indentation.
	'spec.json 541',
]);

// Inputs whose hast differs from remark-rehype's, though their mdast is the same.
const REMARK_HAST_DIFFERENCES = new Set([
	// Spaces at the start of a link after a break stay, as in `markdownToHtml`. remark-rehype removes them. Both render
	// the same.
	JSON.stringify(AFTER_BREAKS),
	// Line breaks in image descriptions are spaces, as in `markdownToHtml`. remark-rehype joins the words.
	JSON.stringify(IMAGE_BREAKS),
	// Code of one blank line keeps it, as in `markdownToHtml`. remark-rehype leaves the code empty.
	JSON.stringify(BLANK_CODE),
]);

// A tree as JSON, with the keys of references sorted: picomark writes them in the same order as other nodes' keys, remark
// its own.
const keyOrder = (tree: unknown) =>
	JSON.stringify(tree, (_, value) =>
		value?.type === 'linkReference' || value?.type === 'imageReference'
			? Object.fromEntries(Object.entries(value).sort())
			: value,
	);

test.each(inputs)('the trees of $name match remark, positions included', ({ name, markdown }) => {
	// remark without remark-frontmatter, which isn't a dev dependency.
	const options = { allowDangerousHtml: true, frontmatter: false };
	const mdast = parser.parse(markdown);
	const tree = markdownToMdast(markdown, options);

	if (REMARK_DIFFERENCES.has(name)) {
		return expect(plain(tree), 'listed in REMARK_DIFFERENCES').not.toStrictEqual(plain(mdast));
	}

	expect(plain(tree), 'mdast').toStrictEqual(plain(mdast));
	expect(keyOrder(tree), 'key order').toBe(keyOrder(mdast));

	const hast = plain(markdownToHast(markdown, options));
	const remarkHast = plain(toRemarkHast.runSync(mdast));

	if (REMARK_HAST_DIFFERENCES.has(name)) {
		expect(hast, 'listed in REMARK_HAST_DIFFERENCES').not.toStrictEqual(remarkHast);
	} else {
		expect(hast, 'hast').toStrictEqual(remarkHast);
	}
});

test.each(fixtures)(
	'trees and Markdown of the $name fixture with CRLF have the same values as with LF',
	({ markdown }) => {
		const crlf = markdown.replaceAll('\n', '\r\n');

		expect(markdownToMdast(crlf, { position: false })).toStrictEqual(
			markdownToMdast(markdown, { position: false }),
		);
		expect(markdownToMarkdown(crlf)).toBe(markdownToMarkdown(markdown));
	},
);

test('blocks end at their last line with content, and quotes also cover bare `>` lines', () => {
	// The source of the first node of `type`.
	const source = (markdown: string, type: string) => {
		const nodes = [...markdownToMdast(markdown).children];

		for (const node of nodes) {
			if (node.type === type) {
				return markdown.slice(node.position!.start.offset, node.position!.end.offset);
			}

			nodes.push(...(node.children ?? []));
		}
	};

	expect(source('>>- one\n>>\n  >  > two', 'list')).toBe('- one');
	expect(source('> - a\n>\n\nb', 'blockquote')).toBe('> - a\n>');
	expect(source('> - a\n>\n\nb', 'list')).toBe('- a');
	expect(source('    a\n      \n\nb', 'code')).toBe('    a');
	expect(source('[^f]: - a\n\n    - b', 'listItem')).toBe('- a');
	expect(source('> `a\n> b*c*', 'text')).toBe('`a\n> b');
	// Blank lines are content in a fence, and an unclosed one runs to the end.
	expect(source('- ```\n  a\n\n- b', 'listItem')).toBe('- ```\n  a\n');
	expect(source('- ```\n  a\n\n', 'listItem')).toBe('- ```\n  a\n\n');
});

test('nodes are inside their parents and after their siblings', () => {
	const lines = [
		'a',
		'- a',
		'  b',
		'- ```',
		'  ```',
		'>',
		'> - a',
		'> > b',
		'[^f]: - a',
		'    - b',
		'    > q',
		'',
		'    ',
		'<!-- a',
		'[x]: /u',
		'===',
	];
	const pairs = lines.flatMap((first) => lines.map((second) => first + '\n' + second));

	for (const markdown of pairs.flatMap((pair) => lines.map((line) => pair + '\n' + line))) {
		const nodes: MdastNode[] = [markdownToMdast(markdown)];

		for (const { position, children = [] } of nodes) {
			const offsets = [
				position!.start,
				...children.flatMap((child) => [child.position!.start, child.position!.end]),
				position!.end,
			].map((point) => point.offset);

			expect(offsets, JSON.stringify(markdown)).toStrictEqual(offsets.toSorted((a, b) => a - b));
			nodes.push(...children);
		}
	}
});

test('markdownToMdast can leave out positions and GFM', () => {
	const tree = markdownToMdast('a ~~b~~ www.example.com', { position: false, gfm: false });

	expect(plain(tree)).toStrictEqual({
		type: 'root',
		children: [{ type: 'paragraph', children: [{ type: 'text', value: 'a ~~b~~ www.example.com' }] }],
	});
});

test.each(inputs)('the plugin path renders the same HTML as the direct path for $name', ({ markdown }) => {
	renderBoth(markdown);
	renderBoth(markdown, { allowDangerousHtml: true, gfm: false, tagFilter: true });
});

// Only sources without `\r` take the fast paths of the block parser.
test.each(inputs)("line endings don't change the trees, positions or HTML of $name", ({ markdown }) => {
	const lf = markdown.replaceAll(/\r\n?/g, '\n');

	// `\r` keeps the offsets, unlike `\r\n`.
	expect(markdownToMdast(lf.replaceAll('\n', '\r'))).toStrictEqual(markdownToMdast(lf));
	expect(renderBoth(lf.replaceAll('\n', '\r\n'))).toBe(markdownToHtml(lf));
});

test('markdownToHtml with plugins starts with unbuilt paragraphs', () => {
	const { tree } = parse('a *b*', undefined, true);

	expect(tree.kind(2)).toBe(arena.PARAGRAPH);
	expect(tree.pending(2)).not.toBe(0);
});

test.each(inputs)('plugins without inline visitors render the same HTML for $name', ({ markdown }) => {
	const html = markdownToHtml(markdown);
	const blocks: Plugin = { name: 'blocks', paragraph() {}, heading() {} };

	// Reads the inline nodes of every second block, starting with the first or the second.
	const everySecond = (skipped: 0 | 1): Plugin => {
		let count = skipped;

		return {
			name: 'some',
			paragraph(node) {
				if (count++ % 2 === 0) {
					void node.children;
				}
			},
			heading(node, ctx) {
				if (count++ % 2 === 0) {
					ctx.textContent(node);
				}
			},
		};
	};

	expect(markdownToHtml(markdown, { plugins: [blocks] })).toBe(html);
	expect(markdownToHtml(markdown, { plugins: [everySecond(0)] })).toBe(html);
	expect(markdownToHtml(markdown, { plugins: [everySecond(1)] })).toBe(html);
});

test('a copied list takes its looseness from its items', () => {
	const copyWithoutLooseItem: Plugin = {
		name: 'copy',
		before(root, ctx) {
			const [list] = root.children;

			ctx.remove(list.children[0]);
			ctx.insertAfter(list, list);
		},
	};
	const markdown = '- a\n\n  x\n- b';
	const hast = markdownToHast(markdown, { plugins: [copyWithoutLooseItem], position: false });

	expect(hast.children).toHaveLength(3);
	expect(JSON.stringify(hast)).not.toContain('"tagName":"p"');
	expect(markdownToHtml(markdown, { plugins: [copyWithoutLooseItem] })).toBe(
		'<ul>\n<li>b</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>\n',
	);
});

test('unbuilt inline content follows edits to definitions and items, and builds for copies and text content', () => {
	const markdown = '[a] *b*\n\n[a]: /x\n';

	expect(markdownToHtml(markdown, { plugins: [set('definition', 'url', '/y')] })).toBe(
		'<p><a href="/y">a</a> <em>b</em></p>\n',
	);
	expect(markdownToHtml(markdown, { plugins: [edit('definition', (node, ctx) => ctx.remove(node))] })).toBe(
		'<p>a <em>b</em></p>\n',
	);

	// A removed footnote definition takes its references with it.
	const removeNote = edit('footnoteDefinition', (node, ctx) => ctx.remove(node));

	expect(markdownToHtml('x[^1]\n\n[^1]: n\n', { plugins: [removeNote] })).toBe('<p>x</p>\n');
	expect(JSON.stringify(markdownToHast('x[^1]\n\n[^1]: n\n', { plugins: [removeNote] }))).not.toContain(
		'user-content',
	);
	expect(markdownToHtml('- b *c*\n', { plugins: [set('listItem', 'checked', true)] })).toBe(
		'<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" checked disabled> b <em>c</em></li>\n</ul>\n',
	);

	const copy = edit('heading', (node, ctx) => ctx.insertAfter(node, ctx.parent(node)!.children[1]));

	expect(markdownToHtml('# a *b*\n\nc `d`\n', { plugins: [copy] })).toBe(
		'<h1>a <em>b</em></h1>\n<p>c <code>d</code></p>\n<p>c <code>d</code></p>\n',
	);

	const id = edit('heading', (node, ctx) => ctx.setAttribute(node, 'id', ctx.textContent(node)));

	expect(markdownToHtml('# a *b*\n', { plugins: [id] })).toBe('<h1 id="a b">a <em>b</em></h1>\n');
});

test('a visitor can call markdownToHtml with plugins without affecting its own document', () => {
	const nested = edit('heading', (node, ctx) =>
		ctx.setAttribute(node, 'title', markdownToHtml('*x* y\n\nz', { plugins: [noop] })),
	);

	// The first call leaves its node storage for the next one to reuse; the nested call must not take it as well.
	for (let i = 0; i < 2; i++) {
		expect(markdownToHtml('# a *b*\n\nc `d`\n', { plugins: [nested] })).toBe(
			'<h1 title="&lt;p&gt;&lt;em&gt;x&lt;/em&gt; y&lt;/p&gt;\n&lt;p&gt;z&lt;/p&gt;\n">a <em>b</em></h1>\n<p>c <code>d</code></p>\n',
		);
	}
});

// Every conversion through a tree leaves its node storage for the next one, which a nested or failed one must not break.
test.each<[string, (markdown: string, options?: { plugins: Plugin[] }) => unknown]>([
	['markdownToHtml', markdownToHtml],
	['markdownToMdast', markdownToMdast],
	['markdownToHast', markdownToHast],
	['markdownToMarkdown', markdownToMarkdown],
	['htmlToMarkdown', (_, options) => htmlToMarkdown('<h1>a <em>b</em></h1><p>c <code>d</code></p>', options)],
	['htmlToMdast', (_, options) => htmlToMdast('<h1>a <em>b</em></h1><p>c <code>d</code></p>', options)],
])('a visitor can call every conversion during %s, also before it throws', (_, convert) => {
	const markdown = '# a *b*\n\nc `d`\n';
	const others = () => [
		markdownToMdast('1. x\n\n| y |\n| - |\n'),
		markdownToHast('1. x\n\n| y |\n| - |\n'),
		markdownToMarkdown('1. x\n\n| y |\n| - |\n'),
		htmlToMarkdown('<ul><li>x</ul>'),
		htmlToMdast('<ul><li>x</ul>'),
		// Last, as shared storage would otherwise send the walk around this call into an endless loop.
		markdownToHtml('> *x*\n\n- y\n', { plugins: [noop] }),
	];
	const expected = convert(markdown, { plugins: [noop] });
	const expectedOthers = others();
	const nested = edit('heading', () => expect(others()).toStrictEqual(expectedOthers));
	const failing = edit('heading', () => {
		others();

		throw new Error('stop');
	});

	for (let i = 0; i < 2; i++) {
		expect(convert(markdown, { plugins: [nested] })).toStrictEqual(expected);
		expect(() => convert(markdown, { plugins: [failing] })).toThrow('stop');
		expect(others()).toStrictEqual(expectedOthers);
	}
});

test("a tree that's used after its release can't change the next document", () => {
	const { tree, root } = parse('a *b*\n', undefined);
	const n = tree.first(root);

	tree.release();
	tree.release();

	const next = parse('a *b*\n', undefined);
	const expected = toMdast(parse('a *b*\n', undefined), true);

	tree.setFlags(n, -1);
	tree.append(root, tree.makeNode(arena.RULE));
	tree.unlink(n);

	expect(tree.following(n, root, true)).toBe(0);
	expect(toMdast(next, true)).toStrictEqual(expected);
});

test('a visitor can call the plugin-free functions, also before it throws', () => {
	const markdown = '# a\n\n- b\n';
	const html = '<h1>a</h1>\n<ul>\n<li>b</li>\n</ul>\n';
	let fail = false;
	const nested = edit('heading', () => {
		markdownToHtml('> x\n\n```\ny\n```\n');
		markdownToMdast('1. x\n\n| y |\n| - |\n');

		if (fail) {
			throw new Error('stop');
		}
	});

	expect(markdownToHtml(markdown, { plugins: [nested] })).toBe(html);
	fail = true;
	expect(() => markdownToHtml(markdown, { plugins: [nested] })).toThrow('stop');
	expect(markdownToHtml(markdown)).toBe(html);
	expect(markdownToHtml(markdown, { plugins: [edit('heading', () => {})] })).toBe(html);
});

test('the context has only its documented members', () => {
	let keys: string[] = [];

	markdownToHtml('a', { plugins: [edit('paragraph', (_node, ctx) => (keys = Object.keys(ctx)))] });
	expect(keys.sort()).toStrictEqual(
		[
			'append',
			'definition',
			'descendants',
			'getAttribute',
			'insertAfter',
			'insertBefore',
			'parent',
			'prepend',
			'remove',
			'replace',
			'set',
			'setAttribute',
			'source',
			'textContent',
		].sort(),
	);
});

test.each<[string, Type, string, string]>([
	['an empty document', 'root', '', 'X\nY\n'],
	['an empty quote', 'blockquote', '>', '<blockquote>\nX\nY\n</blockquote>\n'],
	['an empty heading', 'heading', '#', '<h1>XY</h1>\n'],
	['a heading', 'heading', '# a *b*', '<h1>Xa <em>b</em>Y</h1>\n'],
	['a paragraph', 'paragraph', 'a', '<p>XaY</p>\n'],
	['a link', 'link', '[a](u)', '<p><a href="u">XaY</a></p>\n'],
])('ctx.prepend and ctx.append add to %s', (_, type, markdown, html) => {
	const plugin = edit(type, (node, ctx) => {
		ctx.append(node, { type: 'raw', value: 'Y' });
		ctx.prepend(node, { type: 'raw', value: 'X' });
	});

	expect(markdownToHtml(markdown, { plugins: [plugin] })).toBe(html);
});

test('ctx.append adds rows to a table and visits them in the next pass', () => {
	const cells: string[] = [];
	const row = { type: 'tableRow', children: [{ type: 'tableCell', children: ['b'] }] };
	const append = edit('table', (node, ctx) => ctx.append(node, row));
	const read = edit('tableCell', (node, ctx) => void cells.push(ctx.textContent(node)));

	expect(markdownToHtml('| a |\n| - |', { plugins: [append] })).toBe(
		'<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>b</td>\n</tr>\n</tbody>\n</table>\n',
	);
	markdownToHtml('| a |\n| - |', { plugins: [append, read] });
	expect(cells).toStrictEqual(['a', 'b']);
});

test('ctx.append throws for nodes that have no children', () => {
	const append = edit('image', (node, ctx) => ctx.append(node, 'x'));

	expect(() => markdownToHtml('![a](u)', { plugins: [append] })).toThrow("an image node can't have children");
});

test.each<[Type, string, string]>([
	['blockquote', '> a', '<x-y>\n<p>a</p>\n</x-y>\n'],
	['heading', '# a', '<x-y>a</x-y>\n'],
	['table', '| a |\n| - |', '<x-y>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n</x-y>\n'],
	['tableCell', '| a |\n| - |', '<table>\n<thead>\n<tr>\n<x-y>a</x-y>\n</tr>\n</thead>\n</table>\n'],
])('ctx.set changes the element of a %s with hName', (type, markdown, html) => {
	const plugins = [set(type, 'hName', 'x-y')];

	expect(markdownToHtml(markdown, { plugins })).toBe(html);
	expect(JSON.stringify(markdownToHast(markdown, { plugins }))).toContain('"tagName":"x-y"');
});

test('ctx.set names no fields for a node that has none', () => {
	expect(() => markdownToHtml('a', { plugins: [set('root', 'value', 'b')] })).toThrow(
		"picomark: `value` can't be set on a root node. Replace the node for other changes.",
	);
});

test('ctx.set rejects hName for nodes without an element and for invalid tag names', () => {
	expect(() => markdownToHtml('a', { plugins: [set('text', 'hName', 'b')] })).toThrow(
		"picomark: `hName` can't be set on a text node, only `value`. Replace the node for other changes.",
	);
	expect(() => markdownToHtml('a', { plugins: [set('paragraph', 'hName', 'b onclick=x')] })).toThrow(
		'must be an HTML tag name',
	);
});

test('a view has its current fields and data after each edit', () => {
	const seen: unknown[] = [];
	const plugin = edit('image', (node, ctx) => {
		const read = () => seen.push([node.url, node.title, node.alt, node.data]);

		read();
		ctx.set(node, 'title', 't');
		ctx.set(node, 'alt', 'b');
		ctx.setAttribute(node, 'class', 'x y');
		read();
		ctx.set(node, 'url', '/v');
		ctx.set(node, 'hName', 'x-y');
		ctx.setAttribute(node, 'class', null);
		read();
		expect(() => Object.assign(node.data!.hProperties!, { id: 'a' })).toThrow(TypeError);
	});

	markdownToHtml('![a](/u)', { plugins: [plugin] });
	expect(seen).toStrictEqual([
		['/u', null, 'a', undefined],
		['/u', 't', 'b', { hProperties: { className: ['x', 'y'] } }],
		['/v', 't', 'b', { hName: 'x-y', hProperties: { className: false } }],
	]);
});

test('ctx.getAttribute returns frozen arrays, which ctx.setAttribute takes', () => {
	const plugin = edit('heading', (node, ctx) => {
		ctx.setAttribute(node, 'class', ['a']);

		const value = ctx.getAttribute(node, 'class') as readonly string[];

		expect(() => (value as string[]).push('b')).toThrow(TypeError);
		ctx.setAttribute(node, 'class', [...value, 'c']);
	});

	expect(markdownToHtml('# h', { plugins: [plugin] })).toBe('<h1 class="a c">h</h1>\n');
});

test('ctx.getAttribute checks its arguments when no node has attributes', () => {
	const removed = edit('heading', (node, ctx) => {
		ctx.remove(node);
		ctx.getAttribute(node, 'id');
	});

	expect(() => markdownToHtml('# h', { plugins: [removed] })).toThrow('was removed or replaced');
	expect(() =>
		markdownToHtml('# h', { plugins: [edit('heading', (node, ctx) => void ctx.getAttribute(node, 'a b'))] }),
	).toThrow('must be valid HTML attribute names');
});

test('ctx.getAttribute returns what plugins set, by either name', () => {
	const seen: unknown[] = [];
	const plugin = edit('link', (node, ctx) => {
		const read = () => ['href', 'aria-hidden', 'className'].map((name) => ctx.getAttribute(node, name));

		seen.push(read());
		ctx.setAttribute(node, 'ariaHidden', 'true');
		ctx.setAttribute(node, 'class', ['a', 'b']);
		ctx.setAttribute(node, 'href', null);
		seen.push(read());
	});

	markdownToHtml('[a](u)', { plugins: [plugin] });
	expect(seen).toStrictEqual([
		[undefined, undefined, undefined],
		[false, 'true', ['a', 'b']],
	]);
});

describe('ctx.definition', () => {
	const urls = (markdown: string, before?: Plugin['before']) => {
		const found: (string | undefined)[] = [];
		const find: Plugin = {
			name: 'find',
			before,
			linkReference: (node, ctx) => void found.push(ctx.definition(node)?.url),
			imageReference: (node, ctx) => void found.push(ctx.definition(node)?.url),
		};

		markdownToHtml(markdown, { plugins: [find] });

		return found;
	};

	test('finds the first definition of a label', () => {
		expect(urls('[a][B  c] ![B c]\n\n[b C]: /1\n\n> [b c]: /2')).toStrictEqual(['/1', '/1']);
	});

	test('follows the edits of plugins', () => {
		const found = urls('[a] [b] [c]\n\n> [a]: /1\n\n[a]: /2\n\n[b]: /b\n\n[c]: /c', (root, ctx) => {
			const [, quote, , b, c] = root.children;

			ctx.remove(quote);
			ctx.set(b, 'url', '/x');
			ctx.replace(c, { type: 'definition', identifier: 'c', url: '/y' });
		});

		expect(found).toStrictEqual(['/2', '/x', '/y']);
		expect(urls('[a]\n\n[a]: /1', (root, ctx) => ctx.remove(root.children[1]))).toStrictEqual([undefined]);
	});

	test('a copy of a definition before the others comes first', () => {
		const copy: Plugin = {
			name: 'copy',
			before: (root, ctx) => ctx.insertBefore(root.children[0], root.children[2]),
		};

		expect(markdownToHtml('[a]\n\n[a]: /1\n\n[a]: /2', { plugins: [copy] })).toBe('<p><a href="/2">a</a></p>\n');
	});

	test('a lookup after removing the definition updates content that no plugin read', () => {
		const plugin: Plugin = {
			name: 'late',
			after(root, ctx) {
				const [reference] = ctx.descendants(root, 'linkReference');

				ctx.remove(root.children[2]);
				expect(ctx.definition(reference)).toBeNull();
			},
		};

		expect(markdownToHtml('[a]\n\n[a] x\n\n[a]: /u', { plugins: [plugin] })).toBe('<p>a</p>\n<p>a x</p>\n');
	});

	test('the HTML has edits from before and after a lookup', () => {
		const plugin: Plugin = {
			name: 'edit',
			before(root, ctx) {
				const [, definition] = root.children;
				const [link] = ctx.descendants(root.children[0], 'linkReference');

				ctx.set(definition, 'title', 't');
				ctx.definition(link);
				ctx.set(definition, 'url', '/2');
			},
		};
		const link = '<p><a href="/2" title="t">a</a></p>\n';

		expect(markdownToHtml('[a]\n\n[a]: /1\n\n[a]', { plugins: [plugin] })).toBe(link + link);
	});

	test('throws for other nodes', () => {
		const plugin = edit('link', (node, ctx) => void ctx.definition(node as never));

		expect(() => markdownToHtml('[a](u)', { plugins: [plugin] })).toThrow('a link node has no definition');
	});
});

test('a table that no plugin reads renders the same, with what plugins changed', () => {
	const markdown = '| a | `b` [^1] |\n| :- | - |\n| [x] \\| y |\n| 1 | 2 | 3 |\n\n[x]: /u\n\n[^1]: n';
	const html = markdownToHtml(markdown);

	expect(markdownToHtml(markdown, { plugins: [edit('code', () => {})] })).toBe(html);
	expect(
		markdownToHtml(markdown, { plugins: [edit('table', (node, ctx) => ctx.setAttribute(node, 'id', 't'))] }),
	).toBe(html.replace('<table>', '<table id="t">'));
	expect(markdownToHtml(markdown, { plugins: [set('definition', 'url', '/v')] })).toBe(html.replace('/u', '/v'));
});

test('the plugin path keeps multi-line reference labels with any line ending', () => {
	for (const eol of ['\n', '\r\n', '\r']) {
		const markdown = `[x][a${eol}b]${eol}${eol}[a${eol}b]: /url`;

		expect(renderBoth(markdown)).toBe('<p><a href="/url">x</a></p>\n');
		expect(markdownToMdast(markdown).children[1].identifier).toBe('a b');

		// In a quote, the label drops the next line's `> `. Removing another definition makes the HTML path reindex labels.
		const quoted = `> [a${eol}> b]: /url${eol}${eol}[x][a b]${eol}${eol}[c]: /c`;

		expect(markdownToMdast(quoted).children[0].children![0]).toMatchObject({ identifier: 'a b', label: 'a\nb' });

		const reindex = edit('definition', (node, ctx) => {
			if (node.identifier === 'c') {
				ctx.remove(node);
			}
		});

		expect(markdownToHtml(quoted, { plugins: [reindex] })).toBe(
			'<blockquote>\n</blockquote>\n<p><a href="/url">x</a></p>\n',
		);
	}
});

test('markdownToHast keeps the place of a link title that a plugin replaces among the properties', () => {
	const plugin: Plugin = {
		name: 'attributes',
		link(node, ctx) {
			ctx.setAttribute(node, 'id', 'i');
			ctx.setAttribute(node, 'title', 'T');
		},
	};
	const link = (markdownToHast('[a](/u "t")', { plugins: [plugin] }).children[0] as { children: HastNode[] })
		.children[0];

	expect(link.properties).toStrictEqual({ href: '/u', title: 'T', id: 'i' });
	expect(Object.keys(link.properties!)).toStrictEqual(['href', 'title', 'id']);
});

test('markdownToHast handles wide documents', () => {
	const items = Array.from({ length: 200_000 }, () => '*a*').join(' ');

	expect((markdownToHast('- ' + items, { position: false }).children[0] as { type: string }).type).toBe('element');

	// Distinct footnotes, as one with 200,000 back-references would make a tree past the size limit.
	const labels = Array.from({ length: 50_000 }, (_, i) => `[^${i}]`);
	const references = labels.join(' ') + '\n\n' + labels.map((label) => label + ': note').join('\n\n');

	expect(markdownToHast(references, { position: false }).children.length).toBe(3);
}, 60_000);

test('visitors see mdast fields, parents and text content', () => {
	const seen: string[] = [];

	markdownToHtml('# Title *x*\n\n- [x] [a](/u "t")\n\n```js meta\ncode\n```', {
		plugins: [
			{
				name: 'record',
				heading(node, ctx) {
					seen.push(`heading ${node.depth} ${ctx.textContent(node)} ${ctx.parent(node)?.type}`);
				},
				listItem(node) {
					seen.push(`listItem ${node.checked} ${node.position?.start.line}:${node.position?.start.column}`);
				},
				link(node, ctx) {
					seen.push(`link ${node.url} ${node.title} ${ctx.parent(node)?.type}`);
				},
				code(node) {
					seen.push(`code ${node.lang} ${node.meta} ${JSON.stringify(node.value)}`);
				},
			},
		],
	});
	expect(seen).toStrictEqual([
		'heading 1 Title x root',
		'listItem true 3:1',
		'link /u t paragraph',
		'code js meta "code"',
	]);
});

test('descendants yields the nodes under a node in document order, or those of one type', () => {
	const seen: string[] = [];

	markdownToHtml('# A *b*\n\n> - [c](/u)\n\n![d *f*](/i)\n\n[e]: /v', {
		plugins: [
			{
				name: 'walk',
				before(root, ctx) {
					seen.push(Array.from(ctx.descendants(root), (node) => node.type).join(' '));

					for (const link of ctx.descendants(root, 'link')) {
						const type: 'link' = link.type;

						seen.push(`${type} ${link.url}`);
					}

					seen.push(Array.from(ctx.descendants(root, 'definition'), (node) => node.url).join(' '));
					expect(() => ctx.descendants(root, 'note' as never)).toThrow(
						new TypeError('picomark: `descendants` takes an mdast node type, got "note"'),
					);
				},
				heading(node, ctx) {
					seen.push(Array.from(ctx.descendants(node), (child) => child.type).join(' '));
				},
				image(node, ctx) {
					seen.push(`image ${[...ctx.descendants(node)].length}`);
				},
			},
		],
	});
	expect(seen).toStrictEqual([
		'heading text emphasis text blockquote list listItem paragraph link text paragraph image definition',
		'link /u',
		'/v',
		'text emphasis text',
		'image 0',
	]);
});

test('descendants builds inline content to find inline nodes when nothing built it before', () => {
	const find = (type: 'link' | 'html') => {
		const seen: string[] = [];
		const walk: Plugin = {
			name: 'walk',
			before(root, ctx) {
				for (const node of ctx.descendants(root, type)) {
					seen.push(node.type === 'link' ? node.url : node.value);
				}
			},
		};

		markdownToHtml('a [b](/u) <i>\n\n<div>', { plugins: [walk] });

		return seen;
	};

	expect(find('link')).toStrictEqual(['/u']);
	expect(find('html')).toStrictEqual(['<i>', '<div>']);
});

test('descendants skips nodes removed before their turn and leaves out nodes inserted while iterating', () => {
	const seen: string[] = [];
	const removeQuote: Plugin = {
		name: 'remove-quote',
		before(root, ctx) {
			ctx.remove(root.children[1]);
		},
	};
	const walk: Plugin = {
		name: 'walk',
		before(root, ctx) {
			for (const paragraph of ctx.descendants(root, 'paragraph')) {
				const text = ctx.textContent(paragraph);
				const siblings = ctx.parent(paragraph)!.children;
				const next = siblings[siblings.indexOf(paragraph) + 1];

				seen.push(text);
				// Replacing removes the node being iterated over.
				ctx.replace(paragraph, [
					paragraph,
					{ type: 'paragraph', children: [{ type: 'text', value: text + '2' }] },
				]);

				if (next) {
					ctx.remove(next);
				}
			}
		},
	};

	expect(markdownToHtml('a\n\n> q\n\nb\n\nc\n\n- d\n- e', { plugins: [removeQuote, walk] })).toBe(
		'<p>a</p>\n<p>a2</p>\n<p>c</p>\n<p>c2</p>\n',
	);
	// `b` was removed by `a`, and `d` and `e` with their list by `c`.
	expect(seen).toStrictEqual(['a', 'c']);
});

test('code info strings are decoded before they are split into lang and meta, like GitHub', () => {
	const code = (markdown: string) => markdownToMdast(markdown, { position: false }).children[0];

	expect(code('```a&#x20;b m\nx\n```')).toStrictEqual({ type: 'code', lang: 'a', meta: 'b m', value: 'x' });
	expect(markdownToHtml('```a&#x20;b m\nx\n```')).toBe('<pre><code class="language-a">x\n</code></pre>\n');
	expect(markdownToHast('```a&#x20;b m\nx\n```', { position: false }).children[0].children![0].data).toStrictEqual({
		meta: 'b m',
	});
	// As in remark, the meta keeps trailing whitespace and is decoded.
	expect(code('```js title="x"  \nx\n```')).toStrictEqual({
		type: 'code',
		lang: 'js',
		meta: 'title="x"  ',
		value: 'x',
	});
	expect(code('```  js  m\\* &amp; \nx\n```')).toStrictEqual({ type: 'code', lang: 'js', meta: 'm* & ', value: 'x' });
	// Like GitHub, decoded whitespace at the start is skipped.
	expect(code('``` &#32;a b\nx\n```')).toStrictEqual({ type: 'code', lang: 'a', meta: 'b', value: 'x' });
	expect(markdownToHtml('``` &#32;a b\nx\n```')).toBe('<pre><code class="language-a">x\n</code></pre>\n');

	// Like remark-rehype, any whitespace ends the class (GitHub ends it only at ASCII whitespace).
	const nbsp = '```a\u00a0b\nx\n```';
	const lang = edit('code', (node, ctx) => ctx.set(node, 'lang', 'a\u2003b'));

	expect(markdownToHtml(nbsp)).toBe('<pre><code class="language-a">x\n</code></pre>\n');
	expect(markdownToHtml('```\nx\n```', { plugins: [lang] })).toBe('<pre><code class="language-a">x\n</code></pre>\n');
	expect(markdownToHast(nbsp).children[0].children![0].properties).toStrictEqual({ className: ['language-a'] });
});

test('plugins set the language and meta of code', () => {
	const plugin: Plugin = {
		name: 'lang',
		code(node, ctx) {
			ctx.set(node, 'lang', 'ts');
			ctx.set(node, 'meta', null);
		},
	};

	expect(markdownToHtml('```js x\na\n```', { plugins: [plugin] })).toBe(
		'<pre><code class="language-ts">a\n</code></pre>\n',
	);
	expect(markdownToMdast('```js x\na\n```', { plugins: [plugin], position: false }).children[0]).toStrictEqual({
		type: 'code',
		lang: 'ts',
		meta: null,
		value: 'a',
	});
});

test("views show fields set earlier, and an align array that plugins can't change", () => {
	const seen: unknown[] = [];
	const plugins: Plugin[] = [
		{
			name: 'set',
			code(node, ctx) {
				seen.push(node.lang, node.value);
				ctx.set(node, 'lang', 'ts');
				seen.push(node.lang, node.value);
			},
			table(node) {
				expect(() => (node.align as unknown[]).push('left')).toThrow(TypeError);
				seen.push(node.align);
			},
		},
		{ name: 'read', code: (node) => void seen.push(node.lang) },
	];

	markdownToHtml('```js\na long code value\n```\n\n| a |\n| - |', { plugins });
	expect(seen).toStrictEqual(['js', 'a long code value', 'ts', 'a long code value', 'ts', [null]]);
});

test("views show their children after each edit, and arrays read before it don't change", () => {
	const types = (nodes: readonly NodeView[]) => nodes.map((node) => node.type).join(' ');

	const before = (root: NodeView, ctx: Context) => {
		const [paragraph, list] = root.children;
		const rule = { type: 'thematicBreak' };
		// Reads the children while the edit is under way.
		const reading = {
			get type() {
				return root.children.length ? 'code' : '';
			},
			value: '',
		};

		for (const [parent, change, expected] of [
			[root, () => ctx.insertBefore(paragraph, rule), 'thematicBreak paragraph list'],
			[root, () => ctx.insertAfter(list, reading), 'thematicBreak paragraph list code'],
			[root, () => ctx.replace(root.children[0], [reading, list]), 'code list paragraph list code'],
			[root, () => ctx.remove(root.children[0]), 'list paragraph list code'],
			[list, () => ctx.remove(list.children[0]), 'listItem'],
			// Its inline content is only parsed when it's read.
			[paragraph, () => ctx.replace(paragraph.children[1], 'c'), 'text text'],
		] as const) {
			const held = parent.children;
			const copy = [...held];

			change();
			expect(types(parent.children)).toBe(expected);
			expect(parent.children).toBe(parent.children);
			expect(held.length === copy.length && held.every((node, i) => node === copy[i])).toBe(true);
			expect(() => (parent.children as NodeView[]).pop()).toThrow(TypeError);
		}
	};

	markdownToHtml('a *b*\n\n- x\n- y', { plugins: [{ name: 'edit', before }] });
});

test('plugins replace, remove and insert nodes, set fields and attributes', () => {
	const plugin: Plugin = {
		name: 'edit',
		heading(node, ctx) {
			ctx.setAttribute(node, 'id', ctx.textContent(node).toLowerCase());
		},
		emphasis(node, ctx) {
			ctx.replace(node, { type: 'strong', children: [...node.children] });
		},
		inlineCode(node, ctx) {
			ctx.remove(node);
		},
		link(node, ctx) {
			ctx.set(node, 'url', 'https://example.com' + node.url);
			ctx.insertAfter(node, ' (external)');
		},
		thematicBreak(node, ctx) {
			ctx.insertBefore(node, { type: 'paragraph', children: [{ type: 'text', value: 'end' }] });
		},
	};

	expect(markdownToHtml('# Hello\n\n*a* `b` [c](/d)\n\n***', { plugins: [plugin] })).toBe(
		'<h1 id="hello">Hello</h1>\n<p><strong>a</strong>  <a href="https://example.com/d">c</a> (external)</p>\n<p>end</p>\n<hr />\n',
	);
});

test('setAttribute and hProperties use HTML names and can remove built-in attributes', () => {
	const plugin: Plugin = {
		name: 'attributes',
		link(node, ctx) {
			ctx.setAttribute(node, 'HREF', '/new');
			ctx.setAttribute(node, 'title', null);
			ctx.insertAfter(node, {
				type: 'emphasis',
				data: { hProperties: { className: ['x', 'y'], dataFooBar: 1, hidden: true, id: null } },
				children: ['e'],
			});
		},
	};

	expect(markdownToHtml('[a](/old "t")', { plugins: [plugin] })).toBe(
		'<p><a href="/new">a</a><em class="x y" data-foo-bar="1" hidden>e</em></p>\n',
	);
	expect(
		markdownToHtml('[a](/u "t")', { plugins: [edit('link', (node, ctx) => ctx.setAttribute(node, 'id', 'x'))] }),
	).toBe('<p><a href="/u" title="t" id="x">a</a></p>\n');
});

test('hProperties of inserted links and images replace their URL and title instead of repeating them', () => {
	const link = {
		type: 'link',
		url: '/a',
		title: 't',
		data: { hProperties: { href: '/b', title: 'u' } },
		children: ['x'],
	};
	const image = { type: 'image', url: '/c', title: 't', alt: 'i', data: { hProperties: { src: '/d', title: 'u' } } };
	const plugin = edit('paragraph', (node, ctx) => {
		if (ctx.textContent(node) === 'p') {
			ctx.replace(node, { type: 'paragraph', children: [link, image] } as Content);
		}
	});

	expect(markdownToHtml('p', { plugins: [plugin] })).toBe(
		'<p><a href="/b" title="u">x</a><img alt="i" src="/d" title="u" /></p>\n',
	);
});

test("setAttribute keeps hast names that don't follow from the HTML name as given", () => {
	const names: Plugin = {
		name: 'names',
		paragraph(node, ctx) {
			for (const [name, value] of [
				['constructor', 'x'],
				['ariaDescribedBy', 'y'],
				['dataFooBar', 'z'],
				['htmlFor', 'f'],
				['tabIndex', '1'],
				['ariaLabelledBy', 'l'],
				['aria-hidden', 'h'],
				['xlinkHref', '/x'],
			]) {
				ctx.setAttribute(node, name, value);
			}

			// Like remark-rehype with `hProperties`, names are kept as given, except HTML names that hast spells differently.
			expect(node.data).toStrictEqual({
				hProperties: {
					constructor: 'x',
					ariaDescribedBy: 'y',
					dataFooBar: 'z',
					htmlFor: 'f',
					tabIndex: '1',
					ariaLabelledBy: 'l',
					'aria-hidden': 'h',
					xlinkHref: '/x',
				},
			});
			ctx.setAttribute(node, 'tabindex', '2');
			expect(node.data!.hProperties!.tabindex).toBe('2');
		},
	};

	expect(markdownToHtml('a', { plugins: [names] })).toBe(
		'<p constructor="x" aria-describedby="y" data-foo-bar="z" for="f" tabindex="2" aria-labelledby="l" aria-hidden="h" xlink:href="/x">a</p>\n',
	);
});

test('setAttribute gives HTML names their hast property name', () => {
	const names = edit('paragraph', (node, ctx) => {
		ctx.setAttribute(node, 'class', 'x y');
		ctx.setAttribute(node, 'for', 'f');
		ctx.setAttribute(node, 'http-equiv', 'h');
	});

	expect(plain(markdownToHast('a', { plugins: [names], position: false }).children[0])).toStrictEqual({
		type: 'element',
		tagName: 'p',
		properties: { className: ['x', 'y'], htmlFor: 'f', httpEquiv: 'h' },
		children: [{ type: 'text', value: 'a' }],
	});
});

test('a built-in class (the code language) can be replaced or removed, in HTML and in hast', () => {
	const className = (value: string[] | false) =>
		edit('code', (node, ctx) => ctx.setAttribute(node, 'className', value));
	const code = '```js\nx\n```';
	const codeProperties = (value: string[] | false) =>
		markdownToHast(code, { plugins: [className(value)] }).children[0].children![0].properties;

	expect(markdownToHtml(code, { plugins: [className(['a', 'b'])] })).toBe(
		'<pre><code class="a b">x\n</code></pre>\n',
	);
	expect(codeProperties(['a', 'b'])).toStrictEqual({ className: ['a', 'b'] });
	expect(markdownToHtml(code, { plugins: [className(false)] })).toBe('<pre><code>x\n</code></pre>\n');
	expect(codeProperties(false)).toStrictEqual({ className: false });
});

test.each<[Type, string, string, string, string]>([
	['image', 'alt', '![a](u "t")', '<img src="u" title="t" alt="x" />', '<img src="u" title="t" />'],
	['list', 'start', '3. a', '<ol start="x">', '<ol>'],
	['list', 'class', '- [ ] a', '<ul class="x">', '<ul>'],
	['listItem', 'class', '- [ ] a', '<li class="x">', '<li>'],
	['tableCell', 'align', '| a |\n| :- |', '<th align="x">', '<th>'],
])('the built-in %s attribute %s can be replaced or removed', (type, name, markdown, replaced, removed) => {
	const render = (value: string | false) =>
		markdownToHtml(markdown, { plugins: [edit(type, (node, ctx) => ctx.setAttribute(node, name, value))] });

	expect(render('x')).toContain(replaced);
	expect(render(false)).toContain(removed);
});

test('plugins change markdownToMdast and markdownToHast output too', () => {
	const plugin: Plugin = {
		name: 'upper',
		text(node, ctx) {
			ctx.set(node, 'value', node.value.toUpperCase());
		},
	};

	expect(plain(markdownToMdast('a *b*', { plugins: [plugin], position: false }))).toStrictEqual({
		type: 'root',
		children: [
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'A ' },
					{ type: 'emphasis', children: [{ type: 'text', value: 'B' }] },
				],
			},
		],
	});

	const id = edit('heading', (node, ctx) => ctx.setAttribute(node, 'id', 'x'));

	expect(plain(markdownToHast('# a', { plugins: [id], position: false })).children[0]).toStrictEqual({
		type: 'element',
		tagName: 'h1',
		properties: { id: 'x' },
		children: [{ type: 'text', value: 'a' }],
	});
});

test('an inserted ordered list without start keeps start: null and renders from 1', () => {
	const item = {
		type: 'listItem',
		spread: false,
		children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }],
	};
	const list = { type: 'list', ordered: true, start: null, spread: false, children: [item] } as Content;
	const insert = edit('heading', (node, ctx) => ctx.insertAfter(node, list));

	expect(markdownToMdast('# a', { plugins: [insert] }).children[1]).toMatchObject({ ordered: true, start: null });
	expect(markdownToHtml('# a', { plugins: [insert] })).toBe('<h1>a</h1>\n<ol>\n<li>x</li>\n</ol>\n');

	// In a tight item, a list starting at 1 follows a paragraph without a blank line.
	const nest = edit('paragraph', (node, ctx) => ctx.textContent(node) === 'a' && ctx.insertAfter(node, list));

	expect(markdownToMarkdown('- a\n', { plugins: [nest] })).toBe('* a\n  1. x\n');
});

test("setting an ordered list's start to null reads back as null and renders from 1", () => {
	expect(markdownToMdast('3. a', { plugins: [set('list', 'start', null)] }).children[0]).toMatchObject({
		start: null,
	});
	expect(markdownToHtml('3. a', { plugins: [set('list', 'start', null)] })).toBe('<ol>\n<li>a</li>\n</ol>\n');
});

test("setting an ordered list's start to a negative number writes 1 in Markdown, which can interrupt a paragraph", () => {
	expect(markdownToMarkdown('1. a', { plugins: [set('list', 'start', -1)] })).toBe('1. a\n');

	const negative: Plugin = { name: 'negative', list: (node, ctx) => node.ordered && ctx.set(node, 'start', -1) };

	expect(markdownToMarkdown('- a\n  1. b', { plugins: [negative] })).toBe('* a\n  1. b\n');
});

test('inserted references match definitions by identifier and keep their label as given', () => {
	const reference = (identifier: string, label?: string): Plugin => ({
		name: 'reference',
		paragraph(node, ctx) {
			if (ctx.textContent(node) !== 'p') {
				return;
			}

			ctx.replace(node, {
				type: 'paragraph',
				children: [{ type: 'linkReference', referenceType: 'full', identifier, label, children: ['t'] }],
			});
		},
	});
	// The identifier and label of the definition `[a\*b]`.
	const plugins = [reference('a\\*b', 'a*b')];

	expect(markdownToHtml('[a\\*b]: /u\n\np', { plugins })).toBe('<p><a href="/u">t</a></p>\n');
	expect(plain(markdownToHast('[a\\*b]: /u\n\np', { plugins, position: false }).children[0])).toStrictEqual({
		type: 'element',
		tagName: 'p',
		properties: {},
		children: [
			{ type: 'element', tagName: 'a', properties: { href: '/u' }, children: [{ type: 'text', value: 't' }] },
		],
	});
	expect(
		markdownToMdast('p', { plugins: [reference('x', '&#42;')], position: false }).children[0].children![0],
	).toStrictEqual({
		type: 'linkReference',
		children: [{ type: 'text', value: 't' }],
		label: '&#42;',
		identifier: 'x',
		referenceType: 'full',
	});
	expect(markdownToMdast('p', { plugins: [reference('x')], position: false }).children[0].children![0]).toStrictEqual(
		{
			type: 'linkReference',
			children: [{ type: 'text', value: 't' }],
			identifier: 'x',
			referenceType: 'full',
		},
	);
});

test('markdownToHtml works out list looseness from the final items, like remark-rehype', () => {
	// Removing the only spread item makes the list tight.
	const remove = edit('listItem', (node, ctx) => ctx.textContent(node).startsWith('b') && ctx.remove(node));

	expect(markdownToHtml('- a\n- b\n\n  c\n', { plugins: [remove] })).toBe('<ul>\n<li>a</li>\n</ul>\n');
});

test('plugin edits render in markdownToHtml and markdownToHast as remark-rehype renders the edited mdast', () => {
	const text = (value: string) => ({ type: 'text', value });
	const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children });
	const item = (checked: boolean | null, children: unknown[], spread?: boolean) => ({
		type: 'listItem',
		checked,
		spread,
		children,
	});
	const list = (spread: boolean, items: unknown[]) => ({ type: 'list', ordered: false, spread, children: items });
	const cell = (value: string) => ({ type: 'tableCell', children: [text(value)] });
	// Content that replaces the paragraph `p`, compared with remark-rehype on that content.
	const inserted: [string, unknown][] = [];

	for (const spread of [false, true]) {
		inserted.push(
			[
				'task item starting with a heading',
				list(spread, [item(true, [{ type: 'heading', depth: 2, children: [text('h')] }])]),
			],
			['empty task item', list(spread, [item(false, [])])],
			['items without spread', list(spread, [item(null, [paragraph(text('a')), paragraph(text('b'))])])],
		);
	}

	inserted.push(
		['task item with an empty paragraph', list(false, [item(false, [paragraph()])])],
		[
			'table without align',
			{
				type: 'table',
				children: [
					{ type: 'tableRow', children: [cell('a')] },
					{ type: 'tableRow', children: [cell('b'), cell('c')] },
				],
			},
		],
		['image without alt', paragraph({ type: 'image', url: '/x' })],
		[
			'image reference without alt',
			[
				{ type: 'definition', identifier: 'd', url: '/d' },
				paragraph({ type: 'imageReference', identifier: 'd', referenceType: 'full' }),
			],
		],
		[
			'footnote definition before a task paragraph',
			list(false, [
				item(false, [{ type: 'footnoteDefinition', identifier: 'z', children: [] }, paragraph(text('a'))]),
			]),
		],
		[
			'hName',
			[
				{
					type: 'paragraph',
					data: { hName: 'aside', hProperties: { id: 'x' } },
					children: [
						text('a'),
						{ type: 'break', data: { hName: 'span' } },
						{ ...text('b'), data: { hName: 'mark' } },
					],
				},
				{ type: 'html', value: '<i>', data: { hName: 'div' } },
				{ type: 'code', value: 'c', data: { hName: 'samp' } },
				// Void elements.
				...'area base basefont bgsound br col command embed frame hr image img input keygen link meta param source track wbr'
					.split(' ')
					.map((hName) => ({ type: 'thematicBreak', data: { hName } })),
			],
		],
		[
			'hName on the paragraph of a tight task item',
			list(false, [item(true, [{ type: 'paragraph', data: { hName: 'div' }, children: [text('a')] }])]),
		],
		['hName on a task item', list(false, [{ ...item(true, [paragraph(text('a'))]), data: { hName: 'div' } }])],
		[
			'hName on the last paragraph of a footnote',
			[
				paragraph(text('x'), { type: 'footnoteReference', identifier: 'f' }),
				{
					type: 'footnoteDefinition',
					identifier: 'f',
					children: [{ type: 'paragraph', data: { hName: 'div' }, children: [text('n')] }],
				},
			],
		],
		['hProperties without hName on text', paragraph({ ...text('a'), data: { hProperties: { id: 'x' } } })],
		['spread item outside a list', { type: 'listItem', spread: true, children: [paragraph(text('x'))] }],
		[
			'array properties',
			paragraph({
				type: 'link',
				url: '/u',
				data: {
					hProperties: {
						accept: ['a', 'b'],
						coords: [1, 2],
						exportparts: ['e', 'f'],
						ariaDescribedBy: ['c', 'd'],
					},
				},
				children: [text('l')],
			}),
		],
	);

	const cases: [string, string, Plugin, unknown][] = inserted.map(([name, content]) => [
		name,
		'p',
		edit('paragraph', (node, ctx) => {
			// Only the parsed `p`: none of the inserted content has that text.
			if (ctx.textContent(node) === 'p') {
				ctx.replace(node, content as Content);
			}
		}),
		{ type: 'root', children: structuredClone([content].flat()) },
	]);

	// Edits of parsed Markdown, compared with remark-rehype on markdownToMdast's output.
	cases.push(
		[
			'inserted spread item',
			'- a\n- b',
			edit('listItem', (node, ctx) => {
				if (ctx.textContent(node) === 'a') {
					ctx.insertAfter(node, item(null, [paragraph(text('x'))], true) as Content);
				}
			}),
			undefined,
		],
		[
			'task class removed',
			'- [ ] a\n- b',
			edit('listItem', (node, ctx) => ctx.setAttribute(node, 'class', null)),
			undefined,
		],
		[
			'task class as an array',
			'- a',
			edit('listItem', (node, ctx) => ctx.setAttribute(node, 'className', ['task-list-item'])),
			undefined,
		],
		[
			'task class replaced',
			'- [ ] a\n- b',
			edit('listItem', (node, ctx) => ctx.setAttribute(node, 'class', 'x')),
			undefined,
		],
		[
			'task class next to another',
			'- [ ] a\n- b',
			edit('listItem', (node, ctx) => ctx.setAttribute(node, 'class', 'x task-list-item')),
			undefined,
		],
		['language with a space', '```x\nc\n```', set('code', 'lang', 'a b'), undefined],
		['table without rows', '| a |\n|---|\n| b |', edit('tableRow', (node, ctx) => ctx.remove(node)), undefined],
	);

	for (const [name, markdown, plugin, mdast] of cases) {
		const plugins = [plugin];
		const hast = toRemarkHast.runSync((mdast ?? markdownToMdast(markdown, { plugins, position: false })) as never);

		expect(
			plain(markdownToHast(markdown, { allowDangerousHtml: true, plugins, position: false })),
			name,
		).toStrictEqual(plain(hast));

		const html = markdownToHtml(markdown, { allowDangerousHtml: true, plugins }).replaceAll(' />', '>').trimEnd();

		expect(html, name).toBe(stringify.stringify(hast as never));
	}
});

test.each<[string, MdastNode]>([
	['a dropped link', { type: 'link', url: 'javascript:x', children: [{ type: 'text', value: 'x' }] }],
	['a definition', { type: 'definition', identifier: 'x', url: '/u' }],
	['a footnote reference without a definition', { type: 'footnoteReference', identifier: 'x' }],
	['code', { type: 'code', value: 'x' }],
	['a block quote', { type: 'blockquote', children: [] }],
])('%s in place of a task item gives the list no class', (_, node) => {
	const data = { hName: 'li', hProperties: { className: ['task-list-item'] } };
	const plugins = [edit('listItem', (item, ctx) => ctx.replace(item, { ...node, data }))];

	expect(markdownToHtml('- [ ] a', { plugins })).not.toContain('contains-task-list');
	expect(JSON.stringify(markdownToHast('- [ ] a', { plugins }))).not.toContain('contains-task-list');
});

test('markdownToHast converts table cells outside rows and other nodes in rows like remark-rehype', () => {
	const content = [
		{ type: 'tableCell', children: [{ type: 'text', value: 'c' }] },
		{ type: 'table', children: [{ type: 'tableRow', children: [{ type: 'text', value: 't' }] }] },
		{ type: 'table', children: [{ type: 'break' }] },
	];
	const hast = toRemarkHast.runSync({ type: 'root', children: structuredClone(content) } as never);

	expect(plain(markdownToHast('p', { plugins: [insert(content)], position: false }))).toStrictEqual(plain(hast));

	// A first child that isn't a row still closes the head in markdownToHtml.
	const texts = [
		{
			type: 'table',
			children: [
				{ type: 'text', value: 'x' },
				{ type: 'text', value: 'y' },
			],
		},
	];

	expect(markdownToHtml('p', { plugins: [insert(texts)] })).toContain(
		'<thead>\nx</thead>\n<tbody>\ny</tbody>\n</table>',
	);
});

test('markdownToHtml keeps the text of rows and cells that plugins put in other nodes', () => {
	const text = (value: string) => ({ type: 'text', value });
	const row = (...values: string[]) => ({
		type: 'tableRow',
		children: values.map((value) => ({ type: 'tableCell', children: [text(value)] })),
	});
	const cell = row('a').children[0];
	const cases: [string, unknown, string][] = [
		['cell in the root', cell, '<td>a</td>\n'],
		['row in the root', row('a', 'b'), '<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n'],
		[
			'row in a link',
			{ type: 'link', url: 'lcr', children: [row('a')] },
			'<a href="lcr"><tr>\n<th>a</th>\n</tr>\n</a>',
		],
		[
			'cell in a quote in a table with alignment',
			{ type: 'table', align: ['left'], children: [{ type: 'blockquote', children: [cell] }] },
			'<table>\n<thead>\n<blockquote>\n<td>a</td>\n</blockquote>\n</thead>\n</table>\n',
		],
	];

	for (const [name, content, html] of cases) {
		expect(markdownToHtml('p', { plugins: [insert(content)] }), name).toBe(html);
	}

	const table = '| a | b |\n| - | -: |\n| c | d |';
	const footer = edit('tableRow', (node, ctx) => {
		if (ctx.textContent(node) === 'cd' && ctx.parent(node)!.type === 'table') {
			ctx.replace(node, { type: 'blockquote', data: { hName: 'tfoot' }, children: [node] });
		}
	});

	expect(markdownToHtml(table, { plugins: [footer] })).toContain(
		'<tfoot>\n<tr>\n<th>c</th>\n<th>d</th>\n</tr>\n</tfoot>',
	);

	const nest = edit('tableCell', (node, ctx) => {
		if (ctx.textContent(node) === 'c') {
			ctx.append(node, { type: 'table', align: [null, null], children: [row('x', 'y')] } as Content);
		}
	});

	expect(markdownToHtml(table, { plugins: [nest] })).toContain(
		'<th>y</th>\n</tr>\n</thead>\n</table>\n</td>\n<td align="right">d</td>\n</tr>',
	);
});

test('markdownToHast keeps line breaks in image descriptions and blank code as markdownToHtml does', () => {
	for (const [markdown, html] of [
		['![a\\\nb](u)', '<p><img src="u" alt="a b"></p>'],
		['![a  \nb][r]\n\n[r]: u', '<p><img src="u" alt="a b"></p>'],
		['![`a\nb`](u)', '<p><img src="u" alt="a b"></p>'],
		['![a\\\nb](javascript:x)', '<p>a b</p>'],
		[BLANK_CODE, '<pre><code>\n</code></pre>'],
		['```\n```', '<pre><code></code></pre>'],
	]) {
		expect(stringify.stringify(markdownToHast(markdown) as never), markdown).toBe(html);
		expect(renderBoth(markdown).replace(' />', '>').trimEnd(), markdown).toBe(html);
	}
});

test('markdownToHast leaves the position out of a table body that a plugin added a row to', () => {
	const row = { type: 'tableRow', children: [{ type: 'tableCell', children: ['c'] }] } as Content;
	const plugin = edit('tableRow', (node, ctx) => {
		if (ctx.textContent(node) === 'b') {
			ctx.insertAfter(node, row);
		}
	});
	const table = markdownToHast('| a |\n|---|\n| b |', { plugins: [plugin] }).children[0] as HastNode;

	expect(table.children!.find((node) => node.tagName === 'tbody')!.position).toBeUndefined();
});

test('markdownToHast drops spaces and tabs around line endings in text from plugins, like remark-rehype', () => {
	const value = 'a \n b\t\r\n\tc \r d';
	const paragraph = { type: 'paragraph', children: [{ type: 'text', value }] };
	const hast = toRemarkHast.runSync({ type: 'root', children: [paragraph] } as never);

	expect(plain(hast)).toMatchObject({ children: [{ children: [{ value: 'a\nb\r\nc\rd' }] }] });
	expect(plain(markdownToHast('p', { plugins: [set('text', 'value', value)], position: false }))).toStrictEqual(
		plain(hast),
	);

	// Parsed text keeps the CRs and spaces from character references.
	for (const [markdown, text] of [
		['a&#32;\nb', 'a\nb'],
		['a&#32;&#13;b', 'a\rb'],
		['a\n&#13; b', 'a\n\rb'],
	]) {
		expect(markdownToHast(markdown, { position: false }).children[0], markdown).toMatchObject({
			children: [{ value: text }],
		});
	}
});

test('plugin values keep NUL', () => {
	expect(markdownToMdast('p', { plugins: [insert({ type: 'code', value: 'a\0b' })] }).children[0].value).toBe('a\0b');
	expect(
		markdownToMdast('`x`', { plugins: [set('inlineCode', 'value', 'a\0b')] }).children[0].children![0].value,
	).toBe('a\0b');
	expect(markdownToHtml('`x`', { plugins: [set('inlineCode', 'value', 'a\r\nb\rc')] })).toBe(
		'<p><code>a b c</code></p>\n',
	);

	// Parsed `\r` comes only from character references, which stay.
	for (const markdown of ['![a&#13;b](/u)', '[a](/u "a&#13;b")', "[a]\n\n[a]: /u 'a&#13;b'"]) {
		expect(markdownToHtml(markdown, { plugins: [noop] }), markdown).toBe(markdownToHtml(markdown));
	}
});

test('references whose definition a plugin removed render as their text', () => {
	const options = {
		plugins: [edit('definition', (node, ctx) => ctx.remove(node))],
		position: false,
	};

	expect(markdownToHtml('[a] [t][a] ![i][a] ![`<`][]\n\n[a]: /u\n[`<`]: /v', options)).toBe('<p>a t i &lt;</p>\n');
	expect(plain(markdownToHast('![i][a] [*b*][a]\n\n[a]: /u', options)).children[0].children).toStrictEqual([
		{ type: 'text', value: 'i' },
		{ type: 'text', value: ' ' },
		{ type: 'element', tagName: 'em', properties: {}, children: [{ type: 'text', value: 'b' }] },
	]);

	// An inserted reference without alt or definition, where remark-rehype writes `![][d]`.
	const image = edit('text', (node, ctx) =>
		ctx.replace(node, { type: 'imageReference', identifier: 'd' } as Content),
	);

	expect(plain(markdownToHast('p', { plugins: [image], position: false })).children[0]).toMatchObject({
		children: [{ type: 'text', value: '' }],
	});
});

test('copied views keep their positions, like nodes that remark plugins move', () => {
	const unwrap = edit('emphasis', (node, ctx) => ctx.replace(node, node.children as NodeView[]));
	const tree = markdownToMdast('x *a `b`*', { plugins: [unwrap] });

	expect(tree.children[0].children!.map((node) => node.position?.start.offset)).toStrictEqual([0, 3, 5]);
});

test('inserted nodes keep data.hName, and data.hChildren throws', () => {
	const content = {
		type: 'blockquote',
		data: { hName: 'aside', hProperties: { ariaDescribedBy: ['a', 'b'] } },
		children: [],
	};

	expect(markdownToMdast('p', { plugins: [insert(content)], position: false }).children[0]).toStrictEqual(content);

	const copy = edit('blockquote', (node, ctx) => {
		if (ctx.parent(node)!.children.length === 1) {
			ctx.insertAfter(node, node);
		}
	});

	expect(markdownToMdast('p', { plugins: [insert(content), copy], position: false }).children).toStrictEqual([
		content,
		content,
	]);
	expect(() =>
		markdownToHtml('p', { plugins: [insert({ type: 'blockquote', data: { hChildren: [] }, children: [] })] }),
	).toThrow("picomark: `data.hChildren` isn't supported");
	expect(() => markdownToHtml('p', { plugins: [insert({ type: 'blockquote', children: [null] } as never)] })).toThrow(
		'picomark: content must be mdast nodes, node views or strings, got null',
	);
	// Like remark-rehype, a null `hChildren` is ignored.
	expect(
		markdownToHtml('p', { plugins: [insert({ type: 'blockquote', data: { hChildren: null }, children: [] })] }),
	).toBe('<blockquote>\n</blockquote>\n');
});

test('copies of inserted references keep their label as given', () => {
	const reference = { type: 'linkReference', children: [], label: '&#42;', identifier: 'x', referenceType: 'full' };
	const copy: Plugin = { name: 'copy', after: (root, ctx) => ctx.insertAfter(root.children[0], root.children[0]) };
	const plugins = [insert({ type: 'heading', depth: 1, children: [reference] }), copy];

	expect(markdownToMdast('p', { plugins, position: false }).children).toStrictEqual([
		{ type: 'heading', depth: 1, children: [reference] },
		{ type: 'heading', depth: 1, children: [reference] },
	]);
});

test('inserted tables without align have none in markdownToMdast', () => {
	const table = { type: 'table', children: [{ type: 'tableRow', children: [{ type: 'tableCell', children: [] }] }] };

	expect(markdownToMdast('p', { plugins: [insert(table)], position: false }).children[0]).toStrictEqual(table);
});

test.each([
	[{ type: 'linkReference' }, 'a linkReference node needs an `identifier` or `label`'],
	[
		{ type: 'linkReference', identifier: 'a', referenceType: 'short' },
		'`referenceType` must be "shortcut", "collapsed" or "full", got "short"',
	],
])('inserting the invalid reference %j throws', (reference, error) => {
	const plugins = [insert({ type: 'paragraph', children: [{ ...reference, children: [] }] })];

	expect(() => markdownToHtml('p', { plugins })).toThrow('picomark: ' + error);
});

test('inserted nodes are visited in the next pass, and plugins run in order with before and after hooks', () => {
	const order: string[] = [];
	const plugins: Plugin[] = [
		{
			name: 'first',
			before: () => order.push('first before'),
			text(node, ctx) {
				order.push('first ' + node.value);

				if (node.value === 'a') {
					ctx.insertAfter(node, 'b');
				}
			},
			after: () => order.push('first after'),
		},
		{ name: 'second', text: (node) => order.push('second ' + node.value) },
	];

	expect(markdownToHtml('a', { plugins })).toBe('<p>ab</p>\n');
	expect(order).toStrictEqual(['first before', 'first a', 'second a', 'first b', 'second b', 'first after']);
});

test.each<[Type, string, unknown, string, string]>([
	['image', 'alt', 'b', '![a](/x)', '<p><img src="/x" alt="b"></p>'],
	['imageReference', 'alt', 'b', '![a]\n\n[a]: /x', '<p><img src="/x" alt="b"></p>'],
	['image', 'url', '/y', '![a](/x)', '<p><img src="/y" alt="a"></p>'],
	['image', 'title', 't', '![a](/x)', '<p><img src="/x" alt="a" title="t"></p>'],
	['definition', 'url', '/y', '[a]\n\n[a]: /x', '<p><a href="/y">a</a></p>'],
	['definition', 'title', null, '[a]\n\n[a]: /x "t"', '<p><a href="/x">a</a></p>'],
	['code', 'value', '', '```\nx\n```', '<pre><code></code></pre>'],
	['code', 'value', 'y', '```\n```', '<pre><code>y\n</code></pre>'],
	['listItem', 'checked', null, '- [x] a', '<ul>\n<li>a</li>\n</ul>'],
	['html', 'value', '<i>', 'a <b> c', '<p>a <i> c</p>'],
	['list', 'start', 0, '3. a', '<ol start="0">\n<li>a</li>\n</ol>'],
	['list', 'start', -1, '3. a', '<ol start="-1">\n<li>a</li>\n</ol>'],
])(
	'ctx.set on %s sets %s to %j in markdownToHtml, markdownToHast and markdownToMdast',
	(type, field, value, markdown, html) => {
		const plugins = [set(type, field, value)];
		const options = { allowDangerousHtml: true, plugins };

		expect(markdownToHtml(markdown, options).replaceAll(' />', '>').trimEnd()).toBe(html);
		expect(stringify.stringify(markdownToHast(markdown, options) as never)).toBe(html);
		expect(
			stringify.stringify(toRemarkHast.runSync(markdownToMdast(markdown, { plugins }) as never) as never),
		).toBe(html);
	},
);

test('the root has no parent, and image descriptions have no child nodes to visit', () => {
	const seen: string[] = [];
	const plugin: Plugin = {
		name: 'see',
		root: (node, ctx) => seen.push(String(ctx.parent(node)), ...[...ctx.descendants(node)].map((n) => n.type)),
		imageReference: (node) => seen.push(`children ${node.children.length}`),
		emphasis: () => seen.push('emphasis'),
	};

	markdownToHtml('![a *b*]\n\n[a *b*]: /c', { plugins: [plugin] });
	expect(seen).toStrictEqual(['null', 'paragraph', 'imageReference', 'definition', 'children 0']);
});

test('nodes inserted into content inserted in the same pass are visited once, with it', () => {
	let breaks = 0;
	const plugin: Plugin = {
		name: 'insert',
		paragraph(node, ctx) {
			if (ctx.textContent(node) === 'p') {
				ctx.insertAfter(node, { type: 'blockquote', children: [{ type: 'paragraph', children: ['q'] }] });
				ctx.insertBefore(ctx.parent(node)!.children[1].children[0], { type: 'thematicBreak' });
			}
		},
		thematicBreak: () => void breaks++,
	};

	expect(markdownToHtml('p', { plugins: [plugin] })).toBe(
		'<p>p</p>\n<blockquote>\n<hr />\n<p>q</p>\n</blockquote>\n',
	);
	expect(breaks).toBe(1);
});

test('inserting into headings and items keeps how they render', () => {
	const prepend = (type: Type, content: Content | Content[]) =>
		edit(type, (node, ctx) => ctx.insertBefore(node.children[0], content));

	expect(markdownToHtml('## a', { plugins: [prepend('heading', 'x')] })).toBe('<h2>xa</h2>\n');
	expect(markdownToHtml('- a\n\n- b', { plugins: [prepend('listItem', [])] })).toBe(
		'<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>\n',
	);
});

test('plugins can insert and read a node for each paragraph of a long document', () => {
	const insert: Plugin = {
		name: 'insert',
		paragraph: (node, ctx) => ctx.insertAfter(node, { type: 'heading', depth: 1, children: ['h'] }),
		heading: (node, ctx) => ctx.insertAfter(node, { type: 'break' }),
	};
	const read = edit('paragraph', (node, ctx) => void [ctx.parent(node)!.children, ctx.textContent(node)]);

	expect(markdownToHtml('a\n\n'.repeat(200_000), { plugins: [insert] })).toContain('<h1>h</h1>');
	expect(markdownToHtml('a\n\n'.repeat(600_000), { plugins: [read] })).toContain('<p>a</p>');
}, 60_000);

test('plugins can be class instances', () => {
	class Upper {
		name = 'upper';
		text(node: NodeView<'text'>, ctx: Context) {
			ctx.set(node, 'value', node.value.toUpperCase());
		}
	}

	expect(markdownToHtml('a', { plugins: [new Upper() as Plugin] })).toBe('<p>A</p>\n');
});

const insert = (content: unknown) => edit('paragraph', (node, ctx) => ctx.replace(node, content as Content));
const hProperty = (name: string) =>
	edit('text', (node, ctx) =>
		ctx.replace(node, { type: 'emphasis', data: { hProperties: { [name]: 'x' } }, children: [] }),
	);
let root: NodeView;

test.each<[string, string, Plugin | Plugin[], string | RegExp]>([
	['an unknown plugin key', 'a', { name: 'bad', txt() {} } as Plugin, /unknown key "txt"/],
	...[{}, { name: 1 }, () => {}, null, 'x'].map((plugin): [string, string, Plugin, RegExp] => [
		`the plugin ${JSON.stringify(plugin) ?? 'function'}`,
		'a',
		plugin as never,
		/must be an object with a `name`/,
	]),
	[
		"a hook that isn't a function",
		'a',
		{ name: 'bad', before: 'x' } as never,
		'picomark: plugin bad: `before` must be a function, got "x"',
	],
	[
		'a missing node',
		'a',
		edit('text', (node, ctx) => ctx.remove(node.children[0])),
		'picomark: nodes passed to the context must be node views from a visitor, got undefined',
	],
	[
		'a view of a removed node',
		'*a*',
		edit('emphasis', (node, ctx) => {
			const text = node.children[0];

			ctx.remove(node);
			ctx.textContent(text);
		}),
		/this text node was removed or replaced, or is inside a removed node/,
	],
	['removing the root', 'a', edit('root', (node, ctx) => ctx.remove(node)), "picomark: can't remove the root"],
	[
		'inserting the root',
		'a',
		{ name: 'root', before: (node) => (root = node), paragraph: (node, ctx) => ctx.insertAfter(node, root) },
		"picomark: can't insert the root",
	],
	[
		'a spread view',
		'*a*',
		edit('emphasis', (node, ctx) => ctx.replace(node, { ...node, type: 'strong' })),
		"picomark: content can't be a spread node view",
	],
	['an unknown node type', 'a', insert({ type: 'nope' }), /nope/],
	[
		"an inserted heading depth that isn't an integer",
		'a',
		insert({ type: 'heading', depth: 2.5, children: [] }),
		/integer from 1 to 6/,
	],
	[
		"an inserted list start that isn't an integer",
		'a',
		insert({ type: 'list', ordered: true, start: 1.5, children: [] }),
		/an integer or null/,
	],
	["a field the node doesn't have", 'a', set('text', 'url', 'x'), /`url` can't be set on a text node/],
	[
		"a text value that isn't a string",
		'a',
		set('text', 'value', 1),
		'picomark: `value` of a text node must be a string, got 1',
	],
	[
		"an image url that isn't a string",
		'![a](/x)',
		set('image', 'url', null),
		'picomark: `url` of an image node must be a string, got null',
	],
	[
		"a link title that isn't a string or null",
		'[a](/x)',
		set('link', 'title', 1),
		'picomark: `title` of a link node must be a string or null, got 1',
	],
	[
		"a code meta that isn't a string or null",
		'```js\nx\n```',
		set('code', 'meta', 1),
		'picomark: `meta` of a code node must be a string or null, got 1',
	],
	[
		"an image alt that isn't a string",
		'![a](/x)',
		set('image', 'alt', null),
		'picomark: `alt` of an image node must be a string, got null',
	],
	['a heading depth out of range', '# a', set('heading', 'depth', 7), /integer from 1 to 6/],
	[
		"a checked state that isn't a boolean or null",
		'- a',
		set('listItem', 'checked', 'x'),
		'picomark: `checked` of a listItem node must be a boolean or null, got "x"',
	],
	['a NaN list start', '1. a', set('list', 'start', Number.NaN), /an integer or null/],
	['an infinite list start', '1. a', set('list', 'start', Infinity), /an integer or null/],
	[
		'a fractional list start',
		'1. a',
		set('list', 'start', 1.5),
		'picomark: `start` of a list node must be an integer or null, got 1.5',
	],
	['a start on a bullet list', '- a', set('list', 'start', 1), 'picomark: only ordered lists have a `start`'],
	['an attribute on text', 'a', edit('text', (node, ctx) => ctx.setAttribute(node, 'id', 'x')), /no element/],
	[
		'an attribute on frontmatter',
		'---\na\n---',
		edit('yaml', (node, ctx) => ctx.setAttribute(node, 'id', 'x')),
		/no element/,
	],
	[
		'an attribute name with a quote',
		'a',
		hProperty('a"b'),
		'picomark: attribute names must be valid HTML attribute names, got "a\\"b"',
	],
	[
		'an attribute name with a space',
		'a',
		hProperty('a b'),
		'picomark: attribute names must be valid HTML attribute names, got "a b"',
	],
	['an attribute name with a `<`', 'a', hProperty('<b'), /must be valid HTML attribute names, got "<b"/],
	['an attribute name with a `>`', 'a', hProperty('a>b'), /must be valid HTML attribute names, got "a>b"/],
	['an attribute name with a `=`', 'a', hProperty('a=b'), /must be valid HTML attribute names, got "a=b"/],
	['an attribute name with a `/`', 'a', hProperty('a/b'), /must be valid HTML attribute names, got "a\/b"/],
	["an attribute name with a `'`", 'a', hProperty("a'b"), /must be valid HTML attribute names, got "a'b"/],
	[
		'the attribute name __proto__',
		'a',
		edit('paragraph', (node, ctx) => ctx.setAttribute(node, '__proto__', 'x')),
		/must be valid HTML attribute names/,
	],
	[
		'the attribute name __PROTO__',
		'a',
		edit('paragraph', (node, ctx) => ctx.setAttribute(node, '__PROTO__', 'x')),
		/must be valid HTML attribute names/,
	],
	[
		'an hName with a space',
		'a',
		insert({ type: 'emphasis', data: { hName: 'img src=x onerror=alert(1)' }, children: [] }),
		'picomark: `data.hName` must be an HTML tag name, got "img src=x onerror=alert(1)"',
	],
	[
		'a long hName, cut to 100 characters in the message',
		'a',
		insert({ type: 'emphasis', data: { hName: 'a '.repeat(51) }, children: [] }),
		`picomark: \`data.hName\` must be an HTML tag name, got "${'a '.repeat(50)}"…`,
	],
	['an async visitor', 'a', { name: 'async', async text() {} }, /plugin async returned a promise from `text`/],
	['an async before hook', 'a', { name: 'async', async before() {} }, /returned a promise from `before`/],
	[
		'a plugin that keeps inserting nodes',
		'**a**',
		edit('strong', (node, ctx) => ctx.replace(node, { type: 'strong', children: [...node.children] })),
		/still inserted nodes after 100 passes; last inserted by edit/,
	],
	[
		'a plugin that doubles the nodes in each pass',
		'a',
		edit('text', (node, ctx) => ctx.replace(node, ['a', 'b'])),
		/still inserted nodes after \d+ passes; last inserted by edit/,
	],
	[
		'a plugin that keeps inserting nodes before another plugin',
		'a',
		[
			{ name: 'inserter', text: (node, ctx) => ctx.insertAfter(node, 'x') },
			{ name: 'other', text() {} },
		],
		/last inserted by inserter\./,
	],
])('%s throws', (_, markdown, plugins, error) => {
	expect(() => markdownToHtml(markdown, { plugins: [plugins].flat() })).toThrow(error);
});

test("views throw outside their own document's plugin run", () => {
	let kept: NodeView;
	let keptContext: Context;
	let descendants: Iterable<NodeView>;

	markdownToHtml('a', {
		plugins: [
			edit('text', (node, ctx) => {
				kept = node;
				keptContext = ctx;
				descendants = ctx.descendants(ctx.parent(node)!);
			}),
		],
	});
	expect(() => kept.type).toThrow(/only be used while plugins run/);
	expect(() => [...descendants]).toThrow(/only be used while plugins run/);
	expect(() => keptContext.descendants(kept)).toThrow(/only be used while plugins run/);
	expect(() => markdownToHtml('b', { plugins: [edit('text', (_, ctx) => ctx.textContent(kept))] })).toThrow(
		/on their own document/,
	);
});

test('deep nesting builds trees and renders through plugins without recursion', () => {
	const depth = 10_000;
	const quotes = '>'.repeat(depth) + ' a';

	renderBoth(quotes);

	const lists = Array.from({ length: 2000 }, (_, i) => '  '.repeat(i) + '- a').join('\n');

	renderBoth(lists);

	const emphasis = '*'.repeat(depth) + 'a' + '*'.repeat(depth);

	renderBoth(emphasis);

	let node: MdastNode = markdownToMdast(quotes, { position: false });

	for (let i = 0; i <= depth; i++) {
		node = node.children![0];
	}

	expect(node.type).toBe('paragraph');

	let element = markdownToHast(quotes, { position: false }) as { children?: unknown[] };

	for (let i = 0; i < depth; i++) {
		element = element.children!.find((child) => (child as { type: string }).type === 'element') as typeof element;
	}

	expect((element as { tagName?: string }).tagName).toBe('blockquote');

	const counts: number[] = [];
	const walk: Plugin = {
		name: 'walk',
		before(tree, ctx) {
			counts.push([...ctx.descendants(tree)].length, [...ctx.descendants(tree, 'heading')].length);
		},
	};

	markdownToHtml('>'.repeat(depth) + ' # a', { plugins: [walk] });
	markdownToHtml(emphasis, { plugins: [walk] });
	expect(counts).toStrictEqual([depth + 2, 1, depth / 2 + 2, 0]);
});

test('node kinds are the indices of their types', () => {
	const kinds = [
		'ROOT',
		'QUOTE',
		'LIST',
		'ITEM',
		'PARAGRAPH',
		'HEADING',
		'RULE',
		'CODE',
		'HTML',
		'TABLE',
		'ROW',
		'CELL',
		'FOOTNOTE',
		'DEFINITION',
		'TEXT',
		'EMPHASIS',
		'STRONG',
		'DELETE',
		'INLINE_CODE',
		'LINK',
		'IMAGE',
		'LINK_REF',
		'IMAGE_REF',
		'FOOTNOTE_REF',
		'BREAK',
		'INLINE_MATH',
		'YAML',
		'TOML',
		'MATH',
		'DIRECTIVE',
	] as const;

	expect(kinds.map((name) => arena[name])).toStrictEqual(arena.TYPES.map((_, kind) => kind));
});

test("position: false leaves positions out of markdownToMdast's result and the plugins' view", () => {
	const seen: unknown[] = [];
	const plugin: Plugin = {
		name: 'seen',
		heading(node) {
			const json = plain(node);

			seen.push(node.position, 'position' in json, 'position' in json.children[0]);
		},
	};
	const tree = markdownToMdast('# a', { plugins: [plugin], position: false });

	expect(seen).toStrictEqual([undefined, false, false]);
	expect('position' in tree.children[0]).toBe(false);
	markdownToMdast('# a', { plugins: [plugin] });
	expect(seen.slice(3)).toStrictEqual([
		{ start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 4, offset: 3 } },
		true,
		true,
	]);
});

// Cases where picomark follows the spec or GitHub.
test.each([
	['indentation in a multi-line code span', '`a\n  b`', '<p><code>a b</code></p>\n'],
	['a list after indented code', '    a\n2. b', '<pre><code>a\n</code></pre>\n<ol start="2">\n<li>b</li>\n</ol>\n'],
	[
		'a list in an interrupting item',
		'a\n- 2. b',
		'<p>a</p>\n<ul>\n<li>\n<ol start="2">\n<li>b</li>\n</ol>\n</li>\n</ul>\n',
	],
	[
		'indented code after an emptied quote',
		'>\n    a\n    b',
		'<blockquote>\n</blockquote>\n<pre><code>a\nb\n</code></pre>\n',
	],
	[
		'blank lines at the end of an unclosed fence',
		'> ```\n> a\n>\n>\nb',
		'<blockquote>\n<pre><code>a\n\n\n</code></pre>\n</blockquote>\n<p>b</p>\n',
	],
	[
		'unclosed raw HTML that the next line closes',
		'> <pre>\n- b',
		'<blockquote>\n<pre>\n</blockquote>\n<ul>\n<li>b</li>\n</ul>\n',
	],
	['a tab before a hard break', 'a\t  \nb', '<p>a<br />\nb</p>\n'],
	['astral punctuation', 'a *😀*b', '<p>a *😀*b</p>\n'],
	[
		'33 nested parentheses in a definition',
		`[a]: ${'('.repeat(33) + ')'.repeat(33)}\n\n[a]`,
		`<p>[a]: ${'('.repeat(33) + ')'.repeat(33)}</p>\n<p>[a]</p>\n`,
	],
	['the rule of three', '*a***b*', '<p><em>a</em>*<em>b</em></p>\n'],
])('markdownToHtml differs from remark on %s', (_, markdown, html) => {
	expect(markdownToHtml(markdown, { allowDangerousHtml: true })).toBe(html);

	const remark = stringify.stringify(toRemarkHast.runSync(parser.parse(markdown)) as never);

	expect(stringify.stringify(markdownToHast(markdown, { allowDangerousHtml: true }) as never)).not.toBe(remark);
});
