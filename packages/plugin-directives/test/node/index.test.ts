import { expect, test, vi } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { directives } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const syntax = [directives()];
const visitNothing: Plugin = { name: 'nothing', text() {} };

const replaceFirst = (node: object): Plugin => ({
	name: 'replace',
	before(root, ctx) {
		ctx.replace(root.children[0], node as never);
	},
});

const container = (fields: object, ...children: object[]): object => ({
	type: 'containerDirective',
	name: 'a',
	attributes: {},
	children,
	...fields,
});

const label = (...children: object[]): object => ({ type: 'paragraph', data: { directiveLabel: true }, children });

test.each(['10:30, a:b, :c, :d[e]{f}', '::youtube{id=x}', 'p\n::a[b]\nq', ':::note Title\n\nb', ':: a ::', ':'])(
	'keeps other colons as text: %j',
	(markdown) => {
		expect(liteToHtml(markdown, { syntax })).toBe(liteToHtml(markdown));
		expect(liteToHtml(markdownToMarkdown(markdown, { syntax }), { syntax })).toBe(liteToHtml(markdown));
	},
);

test('writes attributes in one style', () => {
	expect(markdownToMarkdown(':::a{.b #c .d e f=g h="&quot;&amp;amp;&i"}\n:::', { syntax })).toBe(
		':::a{class="b d" id="c" e f="g" h="&#34;&#38;amp;&#38;i"}\n:::\n',
	);
});

test('escapes only colons that could start or end a container', () => {
	const html = '<p>a: b, 10:30, c::d, :::e</p><p>::g</p><p>:::h</p><p>:::</p>';

	expect(htmlToMarkdown(html, { syntax })).toBe('a: b, 10:30, c::d, :::e\n\n::g\n\n\\:::h\n\n\\:::\n');
	expect(htmlToMarkdown(html)).toBe('a: b, 10:30, c::d, :::e\n\n::g\n\n:::h\n\n:::\n');
});

test('renders with the `html` option, and ignores attributes without it', () => {
	const markdown = ':::note[Hi]{onclick="alert(1)"}\nb\n:::';
	const custom = directives({
		html: ({ name, attributes }) =>
			name === 'note' ? { hName: 'aside', hProperties: { title: attributes.onclick, hidden: true } } : undefined,
	});
	const aside = '<aside title="alert(1)" hidden="">\n<p>Hi</p>\n<p>b</p>\n</aside>\n';

	expect(liteToHtml(markdown, { syntax })).toBe('<div>\n<p>Hi</p>\n<p>b</p>\n</div>\n');
	expect(liteToHtml(markdown, { syntax: [custom] })).toBe(aside);
	expect(markdownToHtml(markdown, { syntax: [custom], plugins: [visitNothing] })).toBe(aside);
	expect(markdownToHast(markdown, { syntax: [custom] }).children).toMatchObject([
		{
			tagName: 'aside',
			properties: { title: 'alert(1)', hidden: true },
			children: [{}, { tagName: 'p' }, {}, { tagName: 'p' }, {}],
		},
	]);
});

test('checks and escapes what `html` returns', () => {
	const render =
		(hName: string, hProperties = {}) =>
		() =>
			liteToHtml(':::a\n:::', { syntax: [directives({ html: () => ({ hName, hProperties }) })] });

	expect(render('i', { className: ['"<', 'b'], id: null, 'data-c': 1 })()).toBe(
		'<i class="&quot;&lt; b" data-c="1">\n</i>\n',
	);
	expect(render('i><script')).toThrow('must be an HTML tag name');
	expect(render('i', { 'a onclick': '' })).toThrow('valid HTML attribute names');
	expect(render('i', { title: {} })).toThrow('must be a string');
});

test('writes an attribute once, also if `html` spells it in two ways', () => {
	const merged = directives({
		html: ({ name, attributes }) => ({ hName: 'aside', hProperties: { className: name, ...attributes } }),
	});
	const options = { syntax: [merged] };
	const markdown = ':::note{.wide TITLE=a title=b __PROTO__=x __proto__=y}\n:::';
	const expected = '<aside class="wide" title="b">\n</aside>\n';

	expect(liteToHtml(markdown, options)).toBe(expected);
	expect(markdownToHtml(markdown, { ...options, plugins: [visitNothing] })).toBe(expected);
	expect(markdownToHast(markdown, options).children[0].properties).toEqual({ className: 'wide', title: 'b' });
});

test('`html` can call picomark', () => {
	const nested = directives({ html: () => ({ hName: 'i', hProperties: { title: liteToHtml('*a*\n\nb') } }) });

	expect(liteToHtml('*c*\n\n:::a\n*d*\n:::\n\n*e*', { syntax: [nested] })).toBe(
		'<p><em>c</em></p>\n<i title="&lt;p&gt;&lt;em&gt;a&lt;/em&gt;&lt;/p&gt;\n&lt;p&gt;b&lt;/p&gt;\n">\n<p><em>d</em></p>\n</i>\n<p><em>e</em></p>\n',
	);
});

test('an empty label that a plugin takes out of its container writes nothing', () => {
	const unwrap: Plugin = {
		name: 'unwrap',
		containerDirective: (node, ctx) => ctx.replace(node, node.children as never),
	};

	expect(markdownToMarkdown('- :::a[]\n  x\n  :::', { syntax, plugins: [unwrap] })).toBe('* x\n');
	expect(markdownToMarkdown('- :::a[]\n  x\n  :::', { syntax })).toBe('* :::a[]\n  x\n  :::\n');
});

test('an empty label that a plugin puts after other content writes nothing', () => {
	const list = { type: 'list', children: [{ type: 'listItem', children: [{ type: 'paragraph', children: [] }] }] };
	const write = (...children: object[]): string =>
		markdownToMarkdown('x', { syntax, plugins: [replaceFirst(container({}, ...children))] });

	expect(write(list, label(), list)).toBe(write(list, list));
	expect(write(label(), list)).toBe(':::a[]\n*\n:::\n');
});

test('plugins can tell labels from other paragraphs', () => {
	const labels: string[] = [];
	const collect: Plugin = {
		name: 'collect',
		paragraph(node, ctx) {
			if (node.data?.directiveLabel) {
				labels.push(ctx.textContent(node));
			}
		},
	};

	markdownToHtml(':::a[b]\nc\n:::', { syntax, plugins: [collect] });
	expect(labels).toEqual(['b']);
});

test('works with its own copy of core, as separate bundles have', async () => {
	vi.resetModules();

	const { directives: separate } = await import('../../src/index.ts');
	const own = [separate({ html: ({ attributes }) => ({ hName: 'div', hProperties: attributes }) })];
	const markdown = ':::note{title="A &amp; &quot;B&quot; &amp;lt;"}\n:::';

	expect(markdownToHtml(markdown, { syntax: own })).toBe('<div title="A &amp; &quot;B&quot; &amp;lt;">\n</div>\n');
	expect(markdownToMarkdown(markdown, { syntax: own })).toBe(markdownToMarkdown(markdown, { syntax }));
});

test('attributes from plugins replace those of the directive', () => {
	const own = [directives({ html: ({ attributes }) => ({ hName: 'div', hProperties: attributes }) })];
	const plugin: Plugin = {
		name: 'change',
		containerDirective(node, ctx) {
			ctx.setAttribute(node, 'title', null);
			ctx.setAttribute(node, 'class', 'x');
		},
	};

	expect(markdownToHtml(':::a{.b title="c=&quot;d&quot;" id=e}\n:::', { syntax: own, plugins: [plugin] })).toBe(
		'<div id="e" class="x">\n</div>\n',
	);
});

test('plugins visit, change and insert directives', () => {
	let runs = 0;

	const plugin: Plugin = {
		name: 'change',
		before() {
			runs = 0;
		},
		containerDirective(node, ctx) {
			if (runs++ !== 0) {
				return;
			}

			ctx.setAttribute(node, 'class', node.name);
			expect(Object.isFrozen(node.attributes)).toBe(true);
			ctx.set(node, 'name', 'x');
			ctx.set(node, 'attributes', { b: 'c"' });
			expect(node.attributes).toEqual({ b: 'c"' });
			ctx.insertAfter(
				node,
				container({ name: 'c' }, label({ type: 'text', value: 'l]' }), container({ name: 'd' })) as never,
			);
		},
	};

	expect(markdownToMarkdown(':::a\n*x*\n:::', { syntax, plugins: [plugin] })).toBe(
		':::x{b="c&#34;"}\n*x*\n:::\n\n::::c[l\\]]\n:::d\n:::\n::::\n',
	);
	expect(markdownToHtml(':::a\n*x*\n:::', { syntax, plugins: [plugin] })).toBe(
		'<div class="a">\n<p><em>x</em></p>\n</div>\n<div>\n<p>l]</p>\n<div>\n</div>\n</div>\n',
	);
});

test('rejects names and attributes that Markdown can not hold, and directives without the syntax', () => {
	const insert =
		(fields: object, options: object = { syntax }) =>
		() =>
			markdownToMarkdown('x', { ...options, plugins: [replaceFirst(container(fields))] });

	expect(insert({ name: 'a b' })).toThrow('`name` of a containerDirective');
	expect(insert({ name: undefined })).toThrow('`name` of a containerDirective');
	expect(insert({ name: 'a\0' })).toThrow('`name` of a containerDirective');
	expect(insert({ attributes: { 'a"': '' } })).toThrow("can't have an attribute named");
	expect(insert({ attributes: 'b' })).toThrow('`attributes` of a containerDirective');
	expect(insert({ attributes: ['b'] })).toThrow('`attributes` of a containerDirective');
	expect(insert({}, {})).toThrow('must be an mdast node type');
	expect(insert({ attributes: null })()).toBe(':::a\n:::\n');
});

test('markdownToMarkdown never turns code in a label into HTML', () => {
	for (const value of [']<img src=x onerror=alert(1)>', '[', ']][[[`', '\\]']) {
		const code = { type: 'inlineCode', value };
		const plugins = [replaceFirst(container({}, label(code)))];
		const written = markdownToMarkdown('x', { syntax, plugins });

		expect(liteToHtml(written, { syntax }).replaceAll(/<!--[[\]]+-->/g, '')).toBe(
			markdownToHtml('x', { syntax, plugins }),
		);
	}
});

test('nests at most 100 containers', () => {
	const markdown = Array.from({ length: 150 }, (_, i) => ':'.repeat(153 - i) + 'a').join('\n');

	expect(liteToHtml(markdown, { syntax }).match(/<div>/g)).toHaveLength(100);
	expect(liteToHtml('> :::a\n' + ':::b\n:::\n'.repeat(200), { syntax }).match(/<div>/g)).toHaveLength(201);
});

test('fences are only longer than the lines that would end them', () => {
	const write = (markdown: string) => markdownToMarkdown(markdown, { syntax }).split('\n')[0];

	expect(write('::::::a\nx::::\n\n```\n:::x\n    ::::\n```\n\n> :::b\n> :::')).toBe(':::a');
	expect(write('::::::a\n- ```\n  ::::\n  ```')).toBe(':::::a');
	expect(write('::::::a\n- - ```\n    ::::\n    ```')).toBe(':::a');
});

const NESTED = Array.from({ length: 100 }, (_, i) => ':'.repeat(103 - i) + 'a\n').join('');

test.each([
	['one run', 'x' + ':'.repeat(500_000)],
	['short runs', 'a:'.repeat(500_000)],
	['one run in code', '```\nx' + ':'.repeat(500_000) + '\n    ' + ':'.repeat(500_000) + '\n```'],
])('colons in 100 containers take linear time and space: %s', { retry: 2, timeout: 60_000 }, (_, content) => {
	const time = (markdown: string): number => {
		const runs = Array.from({ length: 3 }, () => {
			const start = performance.now();

			expect(markdownToMarkdown(markdown, { syntax }).length).toBeLessThan(markdown.length + 10_000);

			return performance.now() - start;
		});

		return Math.min(...runs);
	};

	const single = time(':::a\n' + content);

	expect(time(NESTED + content) / single).toBeLessThan(10);
});

test('a blank line in a directive keeps the list around it tight', () => {
	expect(markdownToHtml('- \n  :::n\n\n-\n\n', { syntax })).toBe(
		'<ul>\n<li>\n<div>\n</div>\n</li>\n<li></li>\n</ul>\n',
	);
});
