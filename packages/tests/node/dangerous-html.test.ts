import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { examples, plain, renderBoth } from './helpers.ts';
import type { Content, MarkdownToHtmlOptions, MdastNode, Plugin } from '@picomark/node';

const DANGEROUS = { allowDangerousHtml: true };
const IMG = '<img src=x onerror=alert(1)>';
const IMG_TEXT = '&lt;img src=x onerror=alert(1)&gt;';

/** Renders like `renderBoth`, and checks that `/lite` writes the same. */
function render(markdown: string, options?: MarkdownToHtmlOptions): string {
	const html = renderBoth(markdown, options);

	expect(liteToHtml(markdown, options), '/lite').toBe(html);

	return html;
}

const append = (...content: Content[]): Plugin => ({ name: 'append', after: (root, ctx) => ctx.append(root, content) });

test.each([
	['inline tags', `a ${IMG} b`, `<p>a ${IMG_TEXT} b</p>\n`],
	['text that looks like tags', 'List<String>', '<p>List&lt;String&gt;</p>\n'],
	['a block, as one paragraph', '<div>\n*a*\n</div>', '<p>&lt;div&gt;\n*a*\n&lt;/div&gt;</p>\n'],
	['Markdown between blocks', '<p>\n\n*a*\n\n</p>', '<p>&lt;p&gt;</p>\n<p><em>a</em></p>\n<p>&lt;/p&gt;</p>\n'],
	['a script', '<script>\n\na()\n</script>', '<p>&lt;script&gt;\n\na()\n&lt;/script&gt;</p>\n'],
	['a block in a list item', '- <hr>', '<ul>\n<li>\n<p>&lt;hr&gt;</p>\n</li>\n</ul>\n'],
	[
		'CDATA, declarations and instructions',
		'a <![CDATA[b]]><!D e><?f?>',
		'<p>a &lt;![CDATA[b]]&gt;&lt;!D e&gt;&lt;?f?&gt;</p>\n',
	],
	['a table cell', '| <i> |\n| - |', '<table>\n<thead>\n<tr>\n<th>&lt;i&gt;</th>\n</tr>\n</thead>\n</table>\n'],
])('raw HTML shows as text: %s', (_, markdown, html) => {
	expect(render(markdown)).toBe(html);
});

test.each([
	['a<br>b<BR/>c<br />d<br\n/>e', '<p>a<br>b<BR/>c<br />d<br\n/>e</p>\n'],
	['<br>\nb', '<p><br>\nb</p>\n'],
	['| a<br>b |\n| - |', '<table>\n<thead>\n<tr>\n<th>a<br>b</th>\n</tr>\n</thead>\n</table>\n'],
	['a<br onclick=x>b</br><brx>', '<p>a&lt;br onclick=x&gt;b&lt;/br&gt;&lt;brx&gt;</p>\n'],
	['a&lt;br&gt;b `<br>`', '<p>a&lt;br&gt;b <code>&lt;br&gt;</code></p>\n'],
	// Browsers read these characters as part of the tag name.
	['<div>\n<br\u00a0><br\v/></div>', '<p>&lt;div&gt;\n&lt;br\u00a0&gt;&lt;br\v/&gt;&lt;/div&gt;</p>\n'],
])('only `<br>` without attributes stays HTML: %j', (markdown, html) => {
	expect(render(markdown)).toBe(html);
});

test.each([
	['a <!-- b --> c', '<p>a  c</p>\n'],
	['<!-- a\n\nb -->\n\nc', '<p>c</p>\n'],
	['<!-- a --> b <!-- c -->', '<p>b</p>\n'],
	['<!-- a', ''],
	['a <!--> b <!---> c', '<p>a  b  c</p>\n'],
	['- <!-- a -->\n- b', '<ul>\n<li>\n</li>\n<li>b</li>\n</ul>\n'],
	['![a <!-- b --> c](u)', '<p><img src="u" alt="a  c" /></p>\n'],
	['![a <!-- b --> c](javascript:x)', '<p>a  c</p>\n'],
	['`<!-- a -->` &lt;!-- b -->', '<p><code>&lt;!-- a --&gt;</code> &lt;!-- b --&gt;</p>\n'],
])('comments are left out: %j', (markdown, html) => {
	expect(render(markdown)).toBe(html);
});

test.each([
	'javascript:alert(1)',
	'JaVaScRiPt:alert(1)',
	'javascript&colon;alert(1)',
	'&#106;avascript:alert(1)',
	'vbscript:x',
	'file:///etc/passwd',
	'data:text/html,x',
	'data:image/svg+xml,x',
	'data:image/pngx,x',
])('links and images with unsafe URLs become their text: %s', (url) => {
	expect(render(`[*a* b](${url} "t") ![c *d*](${url})`)).toBe('<p><em>a</em> b c d</p>\n');
	expect(render(`[a] [b][a] ![c][a]\n\n[a]: ${url}`)).toBe('<p>a b c</p>\n');
	expect(JSON.stringify(markdownToHast(`[a](${url}) ![b](${url})`))).not.toMatch(/"(href|src)"/);
	expect(JSON.stringify(markdownToHast(`[a] ![b][a]\n\n[a]: ${url}`))).not.toMatch(/"(href|src)"/);
});

test('autolinks with unsafe URLs become their text', () => {
	expect(render('<javascript:alert(1)>')).toBe('<p>javascript:alert(1)</p>\n');
});

test.each([
	['data:image/png;base64,x', 'data:image/png;base64,x'],
	['data:image/webp,x', 'data:image/webp,x'],
	['data:image/gif;base64,x', 'data:image/gif;base64,x'],
	['data:image/jpeg,x', 'data:image/jpeg,x'],
	['tel:1', 'tel:1'],
	['vscode:x', 'vscode:x'],
	['/javascript:x', '/javascript:x'],
	['#javascript:x', '#javascript:x'],
	// Relative URLs once they're encoded, although browsers ignore these characters in other places.
	['< javascript:x>', '%20javascript:x'],
	['java&#9;script:x', 'java%09script:x'],
	['&#1;javascript:x', '%01javascript:x'],
])('other URLs stay: %s', (url, written) => {
	expect(render(`[a](${url})`)).toBe(`<p><a href="${written}">a</a></p>\n`);
});

test('`allowDangerousHtml` keeps raw HTML and comments, but not unsafe URLs', () => {
	const markdown = `<!-- c -->${IMG}\n\n<br> a <i> [b](javascript:x) ![c](data:x)`;
	const html = `<!-- c -->${IMG}\n<p><br> a <i> b c</p>\n`;

	expect(render(markdown, DANGEROUS)).toBe(html);
	expect(render('<a href="javascript:x">b</a>', DANGEROUS)).toBe('<p><a href="javascript:x">b</a></p>\n');
	expect(
		markdownToHast('a <i> [b](javascript:x)', { ...DANGEROUS, position: false }).children[0].children,
	).toMatchObject([{ value: 'a ' }, { type: 'raw', value: '<i>' }, { value: ' ' }, { type: 'text', value: 'b' }]);
	expect(markdownToHast('![a<!-- c -->](u)', DANGEROUS).children[0]).toMatchObject({
		children: [{ properties: { alt: 'a<!-- c -->' } }],
	});
});

test('only `true` turns `allowDangerousHtml` on', () => {
	const options = { allowDangerousHtml: 'false' as never };

	expect(render(`a ${IMG} [b](javascript:x)`, options)).toBe(`<p>a ${IMG_TEXT} b</p>\n`);
	expect(JSON.stringify(markdownToHast(`a ${IMG}`, options))).not.toContain('raw');
});

test('markdownToHast makes text and `br` elements of raw HTML', () => {
	const hast = (markdown: string) => plain(markdownToHast(markdown, { position: false }).children);
	const text = (value: string) => ({ type: 'text', value });
	const element = (tagName: string, children: unknown[] = []) => ({
		type: 'element',
		tagName,
		properties: {},
		children,
	});

	expect(hast('a <i>b<br><!-- c -->')).toStrictEqual([
		element('p', [text('a '), text('<i>'), text('b'), element('br')]),
	]);
	expect(hast('<div>\na<br>b\n</div>')).toStrictEqual([
		element('p', [text('<div>\na'), element('br'), text('b\n</div>')]),
	]);
	expect(hast('<!-- a -->')).toStrictEqual([]);
	expect(hast('![a<!-- c -->\\<!-- d -->](u)')).toMatchObject([
		{ children: [{ properties: { alt: 'a<!-- d -->' } }] },
	]);
	// Like in the HTML, the paragraph of a block isn't unwrapped in a tight list.
	expect(hast('- <hr>')).toStrictEqual([
		element('ul', [text('\n'), element('li', [text('\n'), element('p', [text('<hr>')]), text('\n')]), text('\n')]),
	]);
	// The nodes have the position of the HTML.
	expect(markdownToHast('a <i>').children[0].children![1].position).toMatchObject({
		start: { offset: 2 },
		end: { offset: 5 },
	});
});

test('hName wraps raw HTML from plugins in an element, in HTML and hast', () => {
	const data = { hName: 'span', hProperties: { id: 'x' } };
	const wrapper = (children: unknown[]) => ({ type: 'element', tagName: 'span', properties: { id: 'x' }, children });
	const text = { type: 'text', value: '<i>' };
	const block = [append({ type: 'html', value: '<i>', data })];
	const inline: Plugin[] = [
		{ name: 'inline', paragraph: (node, ctx) => ctx.append(node, { type: 'html', value: '<i>', data }) },
	];
	const last = (plugins: Plugin[]) => plain(markdownToHast('a', { plugins, position: false }).children.at(-1));

	expect(markdownToHtml('a', { plugins: inline })).toBe('<p>a<span id="x">&lt;i&gt;</span></p>\n');
	expect(last(inline)).toMatchObject({ tagName: 'p', children: [{ value: 'a' }, wrapper([text])] });
	expect(markdownToHtml('a', { plugins: block })).toBe('<p>a</p>\n<span id="x"><p>&lt;i&gt;</p>\n</span>');
	expect(last(block)).toStrictEqual(wrapper([{ type: 'element', tagName: 'p', properties: {}, children: [text] }]));
});

test("mdast and Markdown output don't change, and plugins see raw HTML and URLs", () => {
	const markdown = '<!-- a --> <i>\n\n[b](javascript:x)\n';
	const seen: string[] = [];
	const plugin: Plugin = {
		name: 'read',
		html: (node) => void seen.push(node.value),
		link: (node) => void seen.push(node.url),
	};

	expect(markdownToMdast(markdown).children[0]).toMatchObject({ type: 'html', value: '<!-- a --> <i>' });
	expect(markdownToMarkdown(markdown)).toBe(markdown);
	markdownToHtml(markdown, { plugins: [plugin] });
	expect(seen).toStrictEqual(['<!-- a --> <i>', 'javascript:x']);
});

test('HTML from plugins stays HTML only in `raw` nodes', () => {
	const html = (type: string) => markdownToHtml('a', { plugins: [append({ type, value: '<hr>' })] });

	expect(html('raw')).toBe('<p>a</p>\n<hr>\n');
	expect(html('html')).toBe('<p>a</p>\n<p>&lt;hr&gt;</p>\n');

	const plugins = [append({ type: 'raw', value: '<hr>' })];

	expect(markdownToHast('a', { plugins }).children.at(-1)).toMatchObject({ type: 'raw', value: '<hr>' });
	expect(markdownToMdast('a', { plugins }).children.at(-1)).toStrictEqual({ type: 'html', value: '<hr>' });
	expect(markdownToMarkdown('a', { plugins })).toBe('a\n\n<hr>\n');
	expect(
		markdownToHtml('a', {
			plugins: [append({ type: 'raw', value: '<title>' })],
			tagFilter: true,
		}),
	).toBe('<p>a</p>\n&lt;title>\n');
});

test('plugins see HTML from plugins as `raw`, and HTML of the document as `html`', () => {
	const seen: string[] = [];
	const plugins: Plugin[] = [
		{
			name: 'insert',
			paragraph: (node, ctx) =>
				ctx.append(node, [
					{ type: 'raw', value: '<b>' },
					{ type: 'html', value: '<i>' },
				]),
		},
		{
			name: 'read',
			html: (node) => void seen.push(`html visitor: ${node.type} ${node.value}`),
			raw: (node) => void seen.push(`raw visitor: ${node.type} ${node.value}`),
			after(root, ctx) {
				seen.push(...Array.from(ctx.descendants(root, 'html'), (node) => `html: ${node.value}`));
				seen.push(...Array.from(ctx.descendants(root, 'raw'), (node) => `raw: ${node.value}`));
				seen.push(...Array.from(ctx.descendants(root), (node) => node.type));
			},
		},
	];

	expect(markdownToHtml('<u>', { plugins, allowDangerousHtml: true })).toBe('<u>\n');
	expect(seen).toStrictEqual(['html visitor: html <u>', 'html: <u>', 'html']);
	seen.length = 0;
	expect(markdownToHtml('a <u>', { plugins })).toBe('<p>a &lt;u&gt;<b>&lt;i&gt;</p>\n');
	expect(seen).toStrictEqual([
		'html visitor: html <u>',
		'raw visitor: raw <b>',
		'html visitor: html <i>',
		'html: <u>',
		'html: <i>',
		'raw: <b>',
		'paragraph',
		'text',
		'html',
		'raw',
		'html',
	]);
});

test('`raw` nodes stay `raw` when a plugin moves or copies them', () => {
	const types: string[] = [];
	const copy: Plugin = {
		name: 'copy',
		after(root, ctx) {
			const raw = root.children[1];

			ctx.append(root, { type: 'blockquote', children: [raw, plain(raw) as unknown as MdastNode] });
			ctx.remove(raw);
			types.push(...root.children[1].children.map((node) => node.type));
		},
	};

	expect(markdownToHtml('a', { plugins: [append({ type: 'raw', value: '<hr>' }), copy] })).toBe(
		'<p>a</p>\n<blockquote>\n<hr>\n<hr>\n</blockquote>\n',
	);
	expect(types).toStrictEqual(['raw', 'raw']);
});

test('the JSON of a view has `raw` nodes, also inside other nodes', () => {
	let json: unknown[] = [];
	const plugins: Plugin[] = [
		append({ type: 'blockquote', children: [{ type: 'raw', value: '<hr>' }] }),
		{ name: 'json', after: (root) => void (json = [plain(root), plain(root.children[0].children[0])]) },
	];

	const quote = (type: string) => ({
		type: 'root',
		children: [{ type: 'blockquote', children: [{ type, value: '<hr>' }] }],
	});

	expect(plain(markdownToMdast('', { plugins, position: false }))).toStrictEqual(quote('html'));
	expect(json).toStrictEqual([quote('raw'), { type: 'raw', value: '<hr>' }]);
});

test('a `raw` node can only be replaced, not changed', () => {
	const edit = (after: Plugin['after']) =>
		markdownToHtml(IMG, { plugins: [append({ type: 'raw', value: '<hr>' }), { name: 'edit', after }] });

	expect(() => edit((root, ctx) => ctx.set(root.children[1], 'value', IMG))).toThrow(
		new TypeError("picomark: `value` can't be set on a raw node. Use `ctx.replace` with a new `raw` node."),
	);
	expect(() => edit((root, ctx) => ctx.setAttribute(root.children[1], 'id', 'x'))).toThrow(
		'a raw node has no element to set attribute "id" on',
	);
	expect(() => edit((root, ctx) => ctx.append(root.children[1], 'x'))).toThrow("a raw node can't have children");
	expect(() =>
		edit((root, ctx) => {
			const raw = root.children[1];

			ctx.remove(raw);
			ctx.remove(raw);
		}),
	).toThrow('this raw node was removed');
	expect(edit((root, ctx) => ctx.replace(root.children[1], { type: 'raw', value: '<br>' }))).toBe(
		`<p>${IMG_TEXT}</p>\n<br>\n`,
	);
});

test('no document has `raw` nodes', () => {
	const documents = examples('spec.json').map(({ name, markdown }) => {
		const trees: string[] = [];
		const plugins: Plugin[] = [
			{
				name: 'json',
				raw: () => void trees.push('"type":"raw"'),
				after: (root) => void trees.push(JSON.stringify(root)),
			},
		];

		htmlToMarkdown(markdownToHtml(markdown, { allowDangerousHtml: true, plugins }), { plugins });

		return { name, trees };
	});
	const having = (type: string) =>
		documents.filter(({ trees }) => trees.join('').includes(`"type":"${type}"`)).map(({ name }) => name);

	expect(having('raw')).toStrictEqual([]);
	expect(having('html')).not.toStrictEqual([]);
	expect(documents.filter(({ trees }) => trees.length !== 2)).toStrictEqual([]);
});

test.each<[string, Plugin]>([
	['copies of views', { name: 'copy', after: (root, ctx) => ctx.append(root, root.children[0]) }],
	[
		'plain copies',
		{ name: 'copy', after: (root, ctx) => ctx.append(root, plain(root.children[0]) as unknown as MdastNode) },
	],
	['parsed Markdown', append(...markdownToMdast(IMG).children)],
	['parsed Markdown without positions', append(...markdownToMdast(IMG, { position: false }).children)],
	['a new value', { name: 'set', html: (node, ctx) => ctx.set(node, 'value', node.value + '<i>') }],
	[
		'a new node',
		{
			name: 'new',
			after: (root, ctx) => ctx.append(root, { type: 'html', value: IMG }),
		},
	],
])('HTML of the document that goes through a plugin shows as text: %s', (_, plugin) => {
	for (const position of [true, false]) {
		const hast = JSON.stringify(markdownToHast(IMG, { plugins: [plugin], position }));

		expect(hast).not.toContain('"raw"');
	}

	expect(markdownToHtml(IMG, { plugins: [plugin] })).not.toContain('<img');
});

test('URLs that plugins set are checked, and `href` and `src` attributes do not unblock a link', () => {
	const link = (visit: Plugin['link']) =>
		markdownToHtml('[a](javascript:x)', { plugins: [{ name: 'link', link: visit }] });

	expect(link((node, ctx) => ctx.set(node, 'url', '/u'))).toBe('<p><a href="/u">a</a></p>\n');
	expect(link((node, ctx) => ctx.set(node, 'url', node.url + '?x'))).toBe('<p>a</p>\n');
	expect(link((node, ctx) => ctx.setAttribute(node, 'href', node.url + '?x'))).toBe('<p>a</p>\n');

	const plugins = [append({ type: 'image', url: 'data:text/html,x', alt: 'b' })];

	expect(markdownToHtml('a', { plugins })).toBe('<p>a</p>\nb');
});
