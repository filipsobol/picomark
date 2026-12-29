import { expect, test, vi } from 'vitest';
import { markdownToHtml } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import * as lite from '@picomark/node/html/lite';
import { differences, expected, treeDifferences } from '../fixtures/html-markdown-expected.ts';
import { roundTripCases, unstableRoundTrips } from '../fixtures/round-trip.ts';
import { plain } from './helpers.ts';
import type { MdastNode, Plugin } from '@picomark/node';

test.each(expected.cases)('htmlToMarkdown matches rehype-remark and remark-stringify: $name', (example) => {
	expect(htmlToMarkdown(example.html, example.options)).toBe(differences.get(example.name) ?? example.markdown);
});

// The HTML of the other tests, with its options.
const inputs = [
	...expected.cases.map(({ name, html, options }) => ({ name, html, options })),
	...Object.entries(expected.fixtures).map(([name, { html }]) => ({ name, html, options: undefined })),
	...roundTripCases.map(([name, html, options]) => ({ name, html, options })),
];

test.each(inputs)(
	'htmlToMarkdown from @picomark/node/html/lite matches @picomark/node/html: $name',
	({ html, options }) => {
		expect(lite.htmlToMarkdown(html, options)).toBe(htmlToMarkdown(html, options));
	},
);

test.each(expected.cases)('htmlToMdast matches rehype-remark, positions included: $name', (example) => {
	// JSON has no undefined fields.
	const tree = expect(plain(htmlToMdast(example.html, example.options)));

	(treeDifferences.has(example.name) ? tree.not : tree).toStrictEqual(example.mdast);
});

test.each(Object.entries(expected.fixtures))(
	'htmlToMarkdown matches the unified pipeline on the bench fixture %s rendered to HTML',
	(_, { html, markdown }) => {
		expect(htmlToMarkdown(html)).toBe(markdown);
	},
);

// An editor that opens Markdown as HTML and saves it unchanged gets the same Markdown back.
test.each(roundTripCases)(
	'htmlToMarkdown writes Markdown that a round trip through markdownToHtml keeps: %s',
	(name, html, options) => {
		const markdown = htmlToMarkdown(html, options);
		const again = expect(htmlToMarkdown(markdownToHtml(markdown), options));

		(unstableRoundTrips.has(name) ? again.not : again).toBe(markdown);
	},
);

test('htmlToMdast leaves out positions on request', () => {
	const tree = htmlToMdast('<p>a <b>b</b></p>', { position: false });

	expect(tree).toStrictEqual({
		type: 'root',
		children: [
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'a ' },
					{ type: 'strong', children: [{ type: 'text', value: 'b' }] },
				],
			},
		],
	});
});

test('htmlToMarkdown validates serializer options like markdownToMarkdown', () => {
	expect(() => htmlToMarkdown('<ul><li>a</ul>', { bullet: '-', bulletOther: '-' })).toThrow(/must differ/);
});

test('htmlToMdast caps colspan at 1000, as browsers do', () => {
	const [table] = htmlToMdast('<table><tr><td colspan=2000>a<td>b</table>', { position: false }).children;

	expect(table.children![0].children).toHaveLength(1001);
});

// Rows as browsers lay them out (empty cells as `·`): a cell goes in the next column that no row span from above takes.
// rehype-remark puts E in the second column, after the empty cell for C, and before the one for B, and in the last
// table, E under C, as it inserts C's empty cell at C's index among the cells of the next row, before D's span.
test.each([
	['<table><tr><td>A<td rowspan=3>B<tr><td rowspan=2>C<td>D<tr><td>E</table>', '· · · / A B · / C · D / · · E'],
	[
		'<table><tr><td>A<td>B<td>C<td colspan=2 rowspan=2>D<tr><td>E<td rowspan=2>F<tr><td>G</table>',
		'· · · · · / A B C D · / E F · · · / G · · · ·',
	],
	['<table><tr><td>A<td>B<td rowspan=2>C<td>F<tr><td colspan=2>D<td>E</table>', '· · · · / A B C F / D · · E'],
])('htmlToMdast places cells that span rows like browsers: %s', (html, layout) => {
	const [table] = htmlToMdast(html).children;
	const text = (cell: MdastNode) => cell.children!.map((child) => child.value).join('') || '·';

	expect(table.children!.map((row) => row.children!.map(text).join(' ')).join(' / ')).toBe(layout);
});

test.each([
	[
		"the column a cell goes in, after other cells' spans",
		'<th colspan=2>H<th align=right>R<tr><td align=center>a',
		['center', null, 'right'],
	],
	['a column by its first valid align', '<td align=x>a<td align=constructor>b<tr><td align=left>c', ['left', null]],
])('htmlToMdast aligns %s', (_, cells, align) => {
	const [table] = htmlToMdast('<table><tr>' + cells + '</table>').children;

	expect(table.align).toStrictEqual(align);
});

test('htmlToMarkdown takes linear time on a long row of header cells in a pre', { retry: 2 }, () => {
	// Quadratic time takes about 16 times as long for 4 times the cells, linear about 4 times.
	const time = (cells: number) => {
		const html = '<pre><table><tr>' + '<th>x'.repeat(cells);
		let best = Infinity;

		for (let run = 0; run < 3; run++) {
			const start = performance.now();

			htmlToMarkdown(html);
			best = Math.min(best, performance.now() - start);
		}

		return best;
	};

	expect(time(20_000) / time(5000)).toBeLessThan(10);
});

test('plugins see positions in the HTML and edit the tree before it is serialized', () => {
	const html = '<p>See <a href="/docs">the docs</a>.</p>';
	const seen: unknown[] = [];
	const markdown = htmlToMarkdown(html, {
		plugins: [
			{
				name: 'absolute',
				link(node, ctx) {
					seen.push(
						node.position?.start.offset,
						ctx.source.slice(node.position!.start.offset, node.position!.end.offset),
					);
					ctx.set(node, 'url', 'https://example.com' + node.url);
				},
				text(node, ctx) {
					if (node.value === '.') {
						ctx.remove(node);
					}
				},
			},
		],
	});

	expect(markdown).toBe('See [the docs](https://example.com/docs)\n');
	expect(seen).toStrictEqual([7, '<a href="/docs">the docs</a>']);
});

test('htmlToMarkdown leaves positions out of the tree plugins see on request', () => {
	const seen: unknown[] = [];
	const markdown = htmlToMarkdown('<h1>a</h1>', {
		position: false,
		plugins: [
			{
				name: 'depth',
				heading(node, ctx) {
					seen.push(node.position);
					ctx.set(node, 'depth', 2);
				},
			},
		],
	});

	expect(markdown).toBe('## a\n');
	expect(seen).toStrictEqual([undefined]);
});

test("htmlToMdast leaves positions out of the result and the plugins' view with position: false", () => {
	const seen: unknown[] = [];
	const tree = htmlToMdast('<p>x</p><h1>a</h1>', {
		position: false,
		plugins: [
			{
				name: 'depth',
				heading(node, ctx) {
					seen.push(node.position?.start.offset);
					ctx.set(node, 'depth', 2);
				},
			},
		],
	});

	expect(seen).toStrictEqual([undefined]);
	expect(tree).toStrictEqual({
		type: 'root',
		children: [
			{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] },
			{ type: 'heading', depth: 2, children: [{ type: 'text', value: 'a' }] },
		],
	});
});

test('htmlToMarkdown writes frontmatter that a plugin inserts', () => {
	const plugin: Plugin = {
		name: 'frontmatter',
		root(root, ctx) {
			ctx.insertBefore(root.children[0], { type: 'yaml', value: 'title: x' });
		},
	};

	expect(htmlToMarkdown('<h1>x</h1>', { plugins: [plugin] })).toBe('---\ntitle: x\n---\n\n# x\n');
});

test('htmlToMarkdown converts HTML nested up to the depth limit', () => {
	// With html and body, 512 elements deep.
	expect(htmlToMarkdown('<div>'.repeat(510))).toBe('');
	expect(htmlToMarkdown('<div>'.repeat(510) + 'x')).toBe('x\n');
	expect(htmlToMarkdown('<div>'.repeat(509) + '<hr>')).toBe('***\n');
	expect(htmlToMarkdown('<blockquote>'.repeat(510) + 'x')).toBe('> '.repeat(510) + 'x\n');
	// The conversion recurses; these use the most stack per level.
	expect(() => htmlToMarkdown('<dl><dd>'.repeat(255) + 'x')).not.toThrow();
	expect(() => htmlToMarkdown('<ul><li>'.repeat(255) + 'x')).not.toThrow();
});

test.each([
	['an empty div', '<div>'.repeat(511)],
	['a div with text', '<div>'.repeat(511) + 'x'],
	['an empty element in a div', '<div>'.repeat(510) + '<hr>'],
	['div and span', '<div><span>'.repeat(50_000) + 'x'],
	['list', '<ul><li>'.repeat(10_000) + 'x'],
	['blockquote', '<blockquote>'.repeat(600) + 'x'],
	['link in code', '<div>'.repeat(600) + '<code>a<a href=u>b</a></code>'],
])('htmlToMarkdown and htmlToMdast throw on %s nested deeper than 512 levels', (_, html) => {
	expect(() => htmlToMarkdown(html)).toThrow(new RangeError('picomark: the HTML is nested too deeply to convert'));
	expect(() => htmlToMdast(html)).toThrow(RangeError);
});

test('htmlToMarkdown and htmlToMdast throw on HTML that parses into much more than it has characters', () => {
	// The parser reopens the unclosed elements, with their attributes, in each paragraph.
	const fonts = (count: number) => Array.from({ length: count }, (_, i) => `<font color=${i}>`).join('');
	const names = Array.from({ length: 1000 }, (_, i) => 'a' + i).join(' ');

	for (const html of [
		Array.from({ length: 2000 }, (_, i) => `<p><font color=${i}>x`).join(''),
		'<p>' + fonts(500) + '<p>x'.repeat(4000),
		'<p><a href=' + 'x'.repeat(3200) + '>x' + '<p>x'.repeat(3200),
		'<p><font ' + names + '>x' + '<p>x'.repeat(1000),
		'<p><big><small><nobr><font>' + '<p>x'.repeat(75_000),
	]) {
		expect(() => htmlToMarkdown(html)).toThrow(new RangeError('picomark: the output would be too large'));
		expect(() => htmlToMdast(html)).toThrow(new RangeError('picomark: the output would be too large'));
	}

	// Dense HTML stays below one element per character.
	expect(htmlToMarkdown('<p>x'.repeat(10_000))).toBe(Array(10_000).fill('x').join('\n\n') + '\n');
	expect(htmlToMarkdown('<i>x</i>'.repeat(10_000))).toBe('*' + 'x'.repeat(10_000) + '*\n');

	const link = `<a href="/${'u'.repeat(50)}" title="t">x</a> `;

	expect(htmlToMarkdown(link.repeat(10_000))).toBe(`[x](/${'u'.repeat(50)} "t") `.repeat(10_000).trimEnd() + '\n');
	expect(() => htmlToMdast('<table>' + '<tr><td>x'.repeat(10_000))).not.toThrow();
	expect(() => htmlToMdast('<img src="data:,' + 'x'.repeat(2_000_000) + '">')).not.toThrow();
});

// A URL with the scheme of the base and no host is relative to it.
test.each([
	['http:y', 'http://real.example/b/y'],
	['http:/y', 'http://real.example/y'],
	['HTTP:y?q', 'http://real.example/b/y?q'],
	['https:y', 'https://y/'],
	['http:a/..', 'http://real.example/b/'],
	['http:/a/..', 'http://real.example/'],
	['http:a/../x?q', 'http://real.example/b/x?q'],
])('htmlToMdast resolves %s against the base http://real.example/b/c as browsers do', (href, url) => {
	const [paragraph] = htmlToMdast(`<base href="http://real.example/b/c"><a href="${href}">x</a>`).children;

	expect(paragraph.children![0].url).toBe(url);
});

test("htmlToMarkdown ignores a base URL that isn't absolute http or https, and keeps URLs that don't resolve", () => {
	expect(htmlToMarkdown('<base href="/docs/"><a href="x">x</a>')).toBe('[x](x)\n');
	expect(htmlToMarkdown('<base href="x"><a href="y">y</a>')).toBe('[y](y)\n');
	expect(htmlToMarkdown('<base href="javascript:alert(1)//"><a href="#top">t</a>')).toBe('[t](#top)\n');
	expect(htmlToMarkdown('<base href="https://a.example/docs/"><a href="x">x</a> <a href="http://[">y</a>')).toBe(
		'[x](https://a.example/docs/x) [y](http://%5B)\n',
	);
});

test('htmlToMarkdown takes the language of a pre from the first language class of its code elements', () => {
	expect(htmlToMarkdown('<pre><code class=x>a</code><code class="y language-py">b</code></pre>')).toBe(
		'```py\nab\n```\n',
	);
});

test.each([
	['<pre data-language=js><code>a</code></pre>', 'js'],
	['<pre><code data-lang="py x">a</code></pre>', 'py'],
	['<pre data-language=js lang=en><code>a</code></pre>', 'js'],
	['<pre data-lang=js><code class=language-ts>a</code></pre>', 'ts'],
])('htmlToMarkdown takes the language of a pre from data attributes, if no class has it: %s', (html, lang) => {
	expect(htmlToMarkdown(html)).toBe('```' + lang + '\na\n```\n');
});

test('htmlToMarkdown takes only the first word of the lang of a pre as its language', () => {
	expect(htmlToMarkdown('<pre lang=" js&#10;x">a</pre>')).toBe('```js\na\n```\n');
});

test('htmlToMarkdown collapses white space in nobr and nowrap as in other elements, and keeps it in pre', () => {
	expect(htmlToMarkdown('<p><nobr> a  b </nobr></p><pre><nobr>a  b</nobr></pre>')).toBe('a b\n\n```\na  b\n```\n');
	expect(htmlToMarkdown('<table><tr><th nowrap> a  b </th></table>')).toBe('| a b |\n| --- |\n');
});

test.each([
	['<input value=" a  b"> <input type=submit value=Send>', 'a b Send\n'],
	['<input type=EMAIL value=a@b.co> <input type=url value="javascript:alert(1)">', 'a\\@b.co javascript:alert(1)\n'],
	['<input disabled value=d> <input type=Radio disabled checked> r <input type=checkbox> c', 'd \\[x] r \\[ ] c\n'],
	['<input type=PASSWORD value=x><input type=Hidden value=x><input type=FILE value=x>', ''],
	['<input hidden value=x><ul><li><input type=checkbox hidden>a</ul>', '* [ ] a\n'],
	[
		'<input placeholder=x><input type=image src=x alt=x value=x><datalist id=x><option>x</datalist><input list=x>',
		'',
	],
	['<select><option>a<option selected>b<option selected value=v>c</select>', 'c\n'],
	['<select><option disabled>a<optgroup><option value=b>B</optgroup><option>c</select>', 'B\n'],
	['<select><option>a<option disabled selected>b</select>', 'b\n'],
	['<select disabled><optgroup disabled><option>a</optgroup><option>b</select>', 'b\n'],
	['<select><option label=a></select> <select size=3><option>s</select><select></select>', 'a\n'],
	['<select><option label="New York">NY</option></select>', 'New York\n'],
	['<select multiple><option selected label=Canada>CA<option selected label="">Mexico</select>', 'Canada, Mexico\n'],
	['<select multiple><option selected>x<option selected>y<option>z</select>', 'x, y\n'],
	['<select><div><span><option>&lt;b&gt;</option></span></div><option>c</select>', '\\<b>\n'],
	['<p>a<textarea>\n\n\nfoo</textarea></p>', 'afoo\n'],
])("htmlToMarkdown writes the value of form fields as text, unless the page doesn't show it: %s", (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	["content: 'x'; display: none", 'ab\n'],
	['background: url(x); display: none', 'ab\n'],
	['x: ); display: none', 'ab\n'],
	['display: none; color: red', 'ab\n'],
	['display: none; displays', 'ab\n'],
	['display: !important none', 'axb\n'],
	['display: none !ximportant', 'axb\n'],
	['display: none !importantx', 'axb\n'],
	['display:none;display', 'ab\n'],
	['display:none\\9', 'axb\n'],
])('htmlToMarkdown reads display: none in style as browsers do: %s', (style, markdown) => {
	expect(htmlToMarkdown(`<p>a<span style="${style}">x</span>b</p>`)).toBe(markdown);
});

test.each([
	'<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Milk</p></div></li></ul>',
	'<ul class="todo-list"><li><label class="todo-list__label"><input type="checkbox" disabled checked><span class="todo-list__label__description">Milk</span></label></li></ul>',
	'<ul><li> <p><label><input type=CHECKBOX checked> Milk</label></p></ul>',
])('htmlToMarkdown turns the checkboxes of list items in editors into tasks: %s', (html) => {
	expect(htmlToMarkdown(html)).toBe('* [x] Milk\n');
});

test('htmlToMarkdown keeps the checkbox of a list item that has no text after it', () => {
	const markdown = htmlToMarkdown(
		'<ul><li><input type=checkbox checked><li><input type=checkbox><ul><li>a</ul></ul>',
	);

	expect(markdown).toBe('* [x] &#x20;\n* [ ] &#x20;\n  * a\n');
	expect(markdownToHtml(markdown).match(/<input/g)).toHaveLength(2);
});

test.each([
	['<p>a <a href=u></a> b<a id=x> </a>c<a href=" #x" title=T></a></p>', 'a b c\n'],
	['<p>a<a id=x> </a>b <a href="#x" aria-label=L>&#x200B;</a>c</p>', 'a b \u200Bc\n'],
	['<a href=u aria-label=L title=T><svg></svg></a>', '[L](u "T")\n'],
	['<p><a href=u aria-label=L><i></i></a> a <a href=u title=T><i></i></a> b', '[L](u) a [T](u) b\n'],
	['<a href=u aria-label=" " title="*T* &lt;b> ]: [x](y)"><i></i></a>', '[\\*T\\* \\<b> \\]: \\[x\\]\\(y)](u)\n'],
	['<a href="#x"><img src=i></a> <a href=u><input value=v></a>', '[![](i)](#x) [v](u)\n'],
	[
		'<a href=u><h2>a</h2><h3></h3><i></i></a><ul><li><a id=x></a><div>b</div><li>c</ul>',
		'## [a](u)\n\n###\n\n* b\n* c\n',
	],
])('htmlToMarkdown gives links without visible content their label, or leaves them out: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<audio src=a*b*.mp3></audio> <video src=v.mp4 title=Talk></video>', '[a\\*b\\*.mp3](a*b*.mp3) [Talk](v.mp4)\n'],
	['<video src=v poster=p title=T></video> <audio src=a>x</audio>', '[![](p)](v "T") [x](a)\n'],
	['<a href=u>t<audio src=a></audio></a><a href=u><video src=v title=T></video></a>', '[t](u)\n'],
	['<audio>x</audio> <video poster=p></video><audio title=T></audio>', 'x ![](p)\n'],
])('htmlToMarkdown gives media without content a visible link: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>', '* a\n  * b\n* c\n'],
	['<ul><ul><li>a</li></ul><li>b</li></ul>', '* * a\n\n  b\n'],
])('htmlToMarkdown puts a list directly in a list into the item before it: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<b><pre>\t</pre></b>', '```\n\t\n```\n'],
	['<ul><li><blockquote>a</blockquote><blockquote>b</blockquote></li></ul>', '* > a\n\n  > b\n'],
])('htmlToMarkdown keeps blocks in formatting and items apart: %j', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	// As Google Docs copies it.
	['<b style="font-weight:normal;"><h1>T</h1><p>a <b>b</b></p></b>', '# T\n\na **b**\n'],
	['<b style="font-weight:400">a</b> <b style="font-weight:600">b</b>', 'a **b**\n'],
	['<b><p>one</p><p>two</p></b>', '**one**\n\n**two**\n'],
	['<b><p>one</p><br></b>two', '**one**\n\ntwo\n'],
	['<a href=u><p>one</p><br></a>', '[one](u)\n'],
	['<em><h2>a</h2>b</em>', '## *a*\n\n*b*\n'],
	['<a href=u><ul><li>a<ul><li>b</ul><li>c</ul></a>', '* [a](u)\n  * [b](u)\n* [c](u)\n'],
	['<del><ol start=3><li>a<li>b</ol></del>', '3. ~~a~~\n4. ~~b~~\n'],
	['<b><table><tr><th>a<th>b<tr><td>c</table></b>', '| **a** | **b** |\n| ----- | ----- |\n| **c** |       |\n'],
])('htmlToMarkdown keeps the blocks in links and formatting: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<table role=presentation><tr><td><h1>a</h1><td>b<tr><td><ul><li>c</ul></table>', '# a\n\nb\n\n* c\n'],
	['<table><tr><td><h1>a</h1><td><table><tr><th>b</table></table>', '# a\n\n| b |\n| - |\n'],
	['<table><tr><th>a<tr><td><table hidden><tr><td>b</table>c</table>', '| a |\n| - |\n| c |\n'],
])('htmlToMarkdown writes the content of tables for layout without the table: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<table><caption><p>a <b>b</b></p></caption><tr><th>c</table>', 'a **b**\n\n| c |\n| - |\n'],
	['<table><caption hidden>a</caption><tr><th>c</table>', '| c |\n| - |\n'],
])('htmlToMarkdown writes the caption of a table before it: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test('htmlToMarkdown keeps spaces around wbr', () => {
	expect(htmlToMarkdown('<p>one <wbr>two<wbr> three</p>')).toBe('one \u200Btwo\u200B three\n');
});

test('htmlToMarkdown resolves every URL of a page of images against its base URL', () => {
	const images = Array.from({ length: 1000 }, (_, i) => `<img src=${i}.jpg>`).join('');
	const markdown = htmlToMarkdown('<base href="https://example.com/assets/photos/">' + images);

	expect(markdown.match(/\(https:\/\/example\.com\/assets\/photos\/\d+\.jpg\)/g)).toHaveLength(1000);
});

test.each([
	[
		"a mailto link whose label isn't an email",
		'<p><a href="mailto:script">script</a></p><p>x</p>',
		'[script](mailto:script)\n\nx\n',
	],
	[
		'a mailto link whose label is a URL',
		'<p><a href="mailto:http://a.co">http://a.co</a></p>',
		'[http://a.co](mailto:http://a.co)\n',
	],
	...['command', 'content', 'element', 'isindex', 'menuitem', 'nextid', 'shadow', 'spacer'].map(
		(name): [string, string, string] => [`the text in <${name}>`, `<p>a <${name}>b</${name}></p>`, 'a b\n'],
	),
	['text directly in a list', '<ul>hi &lt;img src=x&gt; [a](u)</ul>', '* hi \\<img src=x> \\[a]\\(u)\n'],
	['text directly in a description list', '<dl>hi &lt;img src=x&gt;</dl>', '* hi \\<img src=x>\n'],
	['a block and hidden text in inline code', '<code>a<div>b</div><i hidden>c</i></code>', '`a b`\n'],
	['blank lines in inline code', '<p><code>a<br><br>&lt;img src=x&gt;</code></p>', '`a <img src=x>`\n'],
	[
		'a line ending in code in an ATX heading',
		'<h3><code>a<br>b &lt;img src=x&gt;</code></h3>',
		'### `a b <img src=x>`\n',
	],
	[
		'a block quote in strong',
		'<b><blockquote><code>a<br>b &lt;img src=x&gt;</code></blockquote></b>',
		'> **`a b <img src=x>`**\n',
	],
	[
		'a block quote in a link',
		'<a href="v" title="&lt;img src=x&gt;"><em>a<blockquote>b<br>c</blockquote></em></a>',
		'[*a*](v "\\<img src=x>")\n\n> [*b\\\n> c*](v "\\<img src=x>")\n',
	],
	['an empty code span before another', '<p><code></code><code>&lt;img src=x&gt;</code></p>', '`<img src=x>`\n'],
	[
		'a list item outside a list in an ordered list',
		'<ol><li><dd><pre>[x](y)</pre></dd></li></ol>',
		'1. * ```\n     [x](y)\n     ```\n',
	],
	[
		'a line ending in code that three backticks close',
		'<p>x <code>`a``b<br></code>&lt;img src=x&gt;</p>',
		'x ``` `a``b  ```\\<img src=x>\n',
	],
	[
		'a byte order mark before a frontmatter fence',
		'<p>&#xFEFF;---</p><p>secret</p><pre>x\n---\n&lt;img src=x&gt;\n</pre>',
		'&#xFEFF;---\n\nsecret\n\n```\nx\n---\n<img src=x>\n```\n',
	],
	[
		'lines in code that would form a table delimiter row',
		'<p><code>a<br>|<br>:-:<br>|&lt;img src=x&gt;</code></p>',
		'`a | :-: |<img src=x>`\n',
	],
	[
		'code that would start a definition in a link',
		'<p><a href="v"><code>a]: q<br>b &lt;img src=x onerror=alert(1)&gt;</code></a></p>',
		'&#x20;[`a]: q b <img src=x onerror=alert(1)>`](v)\n',
	],
	[
		'code that would start a definition in a link in a list item',
		'<ul><li><a href="v"><code>a]: q<br>b &lt;img src=x onerror=alert(1)&gt;</code></a></li></ul>',
		'* &#x20;[`a]: q b <img src=x onerror=alert(1)>`](v)\n',
	],
	[
		'code that would start a definition in a link with a title',
		'<p><a href="v" title="t"><code>a]:q<br>b &lt;img src=x onerror=alert(1)&gt;</code></a></p>',
		'&#x20;[`a]:q b <img src=x onerror=alert(1)>`](v "t")\n',
	],
	['an emptied element between escaped text', '&lt;<u><dt></dt></u>img src=x&gt;', '\\<img src=x>\n'],
	[
		'an emptied element between code spans',
		'<div><code>&lt;img src=x&gt;`</code><u><dt></dt></u><code>y</code></div>',
		'``<img src=x>`y``\n',
	],
	['an emptied element between ! and a link', '<div>!<u><dt></dt></u><a href="v">a</a></div>', '\\![a](v)\n'],
	['an emptied element in a list item', '<ul><li>&lt;<em><ul></ul></em>img src=x&gt;</li></ul>', '* \\<img src=x>\n'],
	[
		'an emptied element in a table cell',
		'<table><tr><td>&lt;<b><ul></ul></b>img src=x&gt;</td></tr></table>',
		'|              |\n| ------------ |\n| \\<img src=x> |\n',
	],
	[
		'text in a list before an ordered list',
		'<ul>x<ol start=7><li><pre>a\n\n&lt;img src=x&gt;</pre></ol></ul>',
		'* x\n\n  7. ```\n     a\n\n     <img src=x>\n     ```\n',
	],
	['a delete in a delete', '<p>a</p><del><del>x</del></del><p>&lt;b&gt;rest</p>', 'a\n\n~~x~~\n\n\\<b>rest\n'],
	// remark-stringify writes `~~~~b~~ c~~`, which opens a fence, and `~~a ~~b~~~~`, which stays text.
	['a delete at the start of a delete', '<del><del>b</del> c</del>', '~~b c~~\n'],
	[
		'a delete at the end of a delete, after an emptied element',
		'<del>a <del><em></em><del>b</del></del></del>',
		'~~a b~~\n',
	],
	// The code spans that unwrapping puts next to each other join, so their backtick runs don't run together.
	[
		'code at the end of a delete at the start of a delete, before code',
		'<del><s><code>:<div>`</s>&lt;img src=x&gt;',
		'~~``:`<img src=x>``~~\n',
	],
	['an emptied delete', '<p>a</p><s><ul><b></b></ul></s><p>rest</p>', 'a\n\n*\n\nrest\n'],
	['an email autolink across elements', '&lt;$<b>x</b>@b.c&gt;', '\\<$**x**@b.c>\n'],
	[
		'an email autolink with a pipe in a table cell',
		'<table><tr><td>&lt;$|@b.c&gt;</td></tr></table>',
		'|            |\n| ---------- |\n| \\<$\\|@b.c> |\n',
	],
	[
		'link text that reads as a definition label',
		'<a href="&lt;x&gt;"><code>]:</code>t</a>',
		'&#x20;[`]:`t](%3Cx%3E)\n',
	],
	[
		'link text over two lines that reads as a definition label',
		'<a href="v"><code>]:</code>x<br>y</a> [`]',
		'&#x20;[`]:`x\\\ny](v) \\[\\`]\n',
	],
	[
		'code in table cells',
		'<table><tr><th>1<th>2<tr><td><pre>a\n\n![x](y)</pre><td><code>b<br>![x](y)</code></table>',
		'| 1           | 2           |\n| ----------- | ----------- |\n| `a ![x](y)` | `b ![x](y)` |\n',
	],
])("htmlToMarkdown doesn't turn text into markup: %s", (_, html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
	expect(markdownToHtml(markdown)).not.toMatch(/<(?:img|script)\b|href="u"/);
});

test.each([
	[
		'a link that reads as a footnote definition',
		'<a href=u>^a<code>]:&lt;img src=x&gt;</code></a>',
		'&#x20;[\\^a`]:<img src=x>`](u)\n',
	],
	[
		'a link that reads as a footnote definition after a hard break',
		'<p>t<br><a href=u>^a<code>]:&lt;img src=x&gt;</code></a></p>',
		't\\\n[\\^a`]:<img src=x>`](u)\n',
	],
	[
		'a link that reads as a footnote definition in a list item',
		'<li><a href=u>^a<code>]:x</code></a>',
		'* &#x20;[\\^a`]:x`](u)\n',
	],
	[
		'a link with code that reads as a footnote definition',
		'<a href=u>^<code>a]:x</code></a>',
		'&#x20;[\\^`a]:x`](u)\n',
	],
	['a link with ^ and a space', '<a href=u>^a b</a>', '[^a b](u)\n'],
])("htmlToMarkdown doesn't write a footnote: %s", (_, html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
	expect(markdownToHtml(markdown)).toContain('<a href="u"');
	expect(markdownToHtml(markdown)).not.toMatch(/<img|footnote/);
});

test('htmlToMarkdown escapes text that would start frontmatter', () => {
	const markdown = htmlToMarkdown('<p>+++</p><p>note</p><p>+++</p>');

	expect(markdown).toBe('\\+++\n\nnote\n\n\\+++\n');
	expect(markdownToHtml(markdown)).toBe('<p>+++</p>\n<p>note</p>\n<p>+++</p>\n');
});

test('htmlToMarkdown writes formatting in formatting of its kind as one span', () => {
	expect(htmlToMarkdown('<b><strong>a</strong></b>')).toBe('**a**\n');
	expect(htmlToMarkdown('<i>a<em>b</em>c</i>')).toBe('*abc*\n');
	// No spaces or escapes where it ends.
	expect(htmlToMarkdown('<b>1<a href=u>2<b>3</b></a><i><b>4</b>5</i></b>')).toBe('**1[23](u)_45_**\n');
});

test.each([
	['<i>a<br></i>b', '*a*\\\nb\n'],
	['a<b><br>b</b>', 'a\\\n**b**\n'],
	['<del><b><i>a<br></i></b></del>- b', '~~**_a_**~~\\\n\\- b\n'],
	['a<i><br></i>b', 'a\\\nb\n'],
	['<p><i><br>a<br></i></p><h1><b>b<br></b></h1>', '\\\n*a*\n\n# **b**\n'],
	['<b>foo </b>bar foo<b> bar</b>', '**foo** bar foo **bar**\n'],
	['<b>a </b> b <i> c </i><b> d</b>', '**a** b *c* **d**\n'],
	['a<b> </b>b<i> <b> </b></i>', 'a b\n'],
	['<i><b>a </b></i><a href=u><b>b </b></a>c', '***a*** [**b** ](u)c\n'],
	['<b>a&nbsp;</b>b', '**a**\u00A0b\n'],
])('htmlToMarkdown moves line breaks and spaces at the edges of formatting out of it: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test('line breaks in table cells are written as <br>', () => {
	const row = (cell: string) => htmlToMarkdown(`<table><tr><th>${cell}</table>`).split('\n')[0];

	expect(row('a<br>b<b><br>c</b><a href=u>d<br>e</a>')).toBe('| a<br>b<br>**c**[d<br>e](u) |');
	expect(row('a<br>')).toBe('| a |');
	expect(row('<code>a<br>b</code>')).toBe('| `a b` |');
	expect(row('a&lt;img src=x<br>onerror=y>')).toBe('| a\\<img src=x<br>onerror=y> |');
});

test('htmlToMarkdown links media and frames only to http, https and relative URLs', () => {
	expect(htmlToMarkdown('<video src=" java&#10;script:alert(1)">play <b>it</b></video>')).toBe('play **it**\n');
	expect(htmlToMarkdown('<audio><source src="javascript:alert(1)">play</audio>')).toBe('play\n');
	expect(htmlToMarkdown('<video src=httpx:a>play</video>')).toBe('play\n');
	expect(htmlToMarkdown('<video src=//a/v.mp4>a</video> <audio src=HTTPS://a/b>b</audio>')).toBe(
		'[a](//a/v.mp4) [b](HTTPS://a/b)\n',
	);
	expect(htmlToMarkdown('<iframe src="javascript:alert(1)" title=t></iframe><iframe src=about:blank></iframe>')).toBe(
		'',
	);
	expect(htmlToMarkdown('<a href=u>a<iframe src=v></iframe></a>')).toBe('[a](u)\n');
	expect(htmlToMarkdown('<iframe src=https://a.co/b></iframe>')).toBe('<https://a.co/b>\n');
});

test.each([
	['<!--a--><p>Hi <!-- -->Bob<!-- -->!</p><!--more--><p>b</p>', 'Hi Bob!\n\nb\n'],
	['<div><a href=u>a<!-- -->b</a></div>', '[ab](u)\n'],
	['<ul><li><!-- --><input type=checkbox checked>a</ul>', '* [x] a\n'],
	['<video src=v.mp4><!-- c --></video>', '[v.mp4](v.mp4)\n'],
])('htmlToMarkdown leaves out comments: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

test.each([
	['<ul><li>a<ul><li>b<li>c</ul><li>d</ul>', '* a\n  * b\n  * c\n* d\n'],
	['<ul><li><div><p>a</p></div><li><div>b<pre>c</pre></div></ul>', '* a\n* b\n  ```\n  c\n  ```\n'],
	['<ul><li><p>a</p><li>b</ul>', '* a\n\n* b\n'],
	['<ul><li>a<div>b</div><li>c</ul>', '* a\n\n  b\n\n* c\n'],
	// Text isn't an element, even when it reads like the name of one.
	['<ul><li>p<li>q</ul>', '* p\n* q\n'],
	// All items of a spread list are spread.
	['<dl><dt>a<dd>b<dt>c<dd>d<dd>e</dl>', '* a\n\n  b\n\n* c\n\n  * d\n  * e\n'],
])('htmlToMarkdown spreads only lists with a p in an item or more than one paragraph: %s', (html, markdown) => {
	expect(htmlToMarkdown(html)).toBe(markdown);
});

// Code laid out as a table, with line numbers as text or drawn by CSS, as highlightjs-line-numbers.js makes them.
test.each([
	[
		'<pre><table>\n<tr>\n<td>1</td>\n<td>a</td>\n</tr>\n<tr>\n<td>2</td>\n<td></td>\n</tr><tr><td>3<td>  b</table></pre>',
		'1\ta\n2\n3\t  b',
	],
	[
		'<pre><table><tr><td><div>1</div><td><div>a</div><tr><td><div>2</div><td><div>  b</div></table></pre>',
		'1\ta\n2\t  b',
	],
	[
		'<pre><code><table><tr><td data-line-number=1><div></div><td>a<tr><td><div></div><td>\n</td><tr><td><div></div><td>  b</table>c</code></pre>',
		'a\n\n  b\nc',
	],
	['<pre><table><tr><td>a<td><td>c<tr><td><tr><td>d</table></pre>', 'a\t\tc\n\nd'],
	['<pre><div>a</div><div>b\n</div><div><br></div>c<br><p>d</p><p>e</p></pre>', 'a\nb\n\nc\nd\ne'],
	['<pre>a<br hidden>b<dialog>x</dialog><dialog open>c</dialog></pre>', 'abc'],
	['<pre><button hidden>Copy</button>a <span hidden>x</span><script>x</script>b‮</pre>', 'a b‮'],
	['<pre>a&#13;</pre>', 'a'],
])('htmlToMarkdown writes blocks and table rows in code as lines: %j', (html, code) => {
	expect(htmlToMarkdown(html)).toBe('```\n' + code + '\n```\n');
});

test.each([
	['1e2', 1],
	['0x10', 0],
	[' +7x', 7],
	['', 1],
	['3000000000', 3000000000],
])('htmlToMdast reads the start of a list as browsers do: %j', (start, number) => {
	expect(htmlToMdast(`<ol start="${start}"><li>a</ol>`).children[0]).toMatchObject({ start: number });
});

test('htmlToMarkdown keeps code next to text and tables apart', () => {
	expect(htmlToMarkdown('<ul>x<pre>&lt;img src=x&gt;</pre></ul>')).toBe('* x\n  ```\n  <img src=x>\n  ```\n');
	// A table after a list doesn't continue the list's last paragraph, which would move it and the code into that item.
	expect(htmlToMarkdown('<ul><ul>@</ul><table></table><pre>&lt;img src=y&gt;</pre>')).toBe(
		'* * @\n\n  |   |\n  | - |\n\n  ```\n  <img src=y>\n  ```\n',
	);
});

test('htmlToMdast keeps a negative start, like rehype-remark, and htmlToMarkdown writes it from 1', () => {
	expect(htmlToMdast('<ol start="-1"><li>x</li></ol>', { position: false }).children[0]).toMatchObject({ start: -1 });
	expect(htmlToMarkdown('<ol start="-1"><li>x</li></ol>')).toBe('1. x\n');
	// `1.` can interrupt a paragraph, so the item stays tight.
	expect(htmlToMarkdown('<ul><li>a<ol start="-1"><li>b</li></ol></li></ul>')).toBe('* a\n  1. b\n');

	// Plugins can set it again without an error.
	const keep: Plugin = { name: 'keep', list: (node, ctx) => ctx.set(node, 'start', node.start) };

	expect(htmlToMarkdown('<ol start="-1"><li>x</li></ol>', { plugins: [keep] })).toBe('1. x\n');
});

test('htmlToMdast reads a list start up to its first non-digit, as browsers do, unlike rehype-remark', () => {
	expect(htmlToMdast('<ol start="1e3"><li>x</li></ol>', { position: false }).children[0]).toMatchObject({ start: 1 });
});

test.each([
	['positive', '9'.repeat(400)],
	['negative', '-' + '9'.repeat(400)],
])("htmlToMdast starts a list from 1 when its %s start doesn't fit in a number, like rehype-remark", (_, start) => {
	expect(htmlToMdast(`<ol start="${start}"><li>x</li></ol>`).children[0]).toMatchObject({ start: 1 });
});

test('htmlToMarkdown leaves out lists without items', () => {
	expect(htmlToMarkdown('<li><ol></ol><section>&lt;b&gt;', { listItemIndent: 'mixed' })).toBe('* \\<b>\n');
	// The empty item can't read as a setext underline.
	expect(htmlToMarkdown('<li>@<dt><ol>', { bullet: '-' })).toBe('- @\n\n  -\n');
});

test('htmlToMarkdown decodes the identifier of a reference a plugin inserts, in a freshly loaded module', async () => {
	vi.resetModules();

	const { htmlToMarkdown: fresh } = await import('@picomark/node/html');
	const plugin: Plugin = {
		name: 'reference',
		paragraph(node, ctx) {
			ctx.insertBefore(node.children[0], { type: 'footnoteReference', identifier: 'a&amp;b' });
		},
	};

	expect(fresh('<p>x</p>', { plugins: [plugin] })).toBe('\\[^a\\&b]x\n');
});

test('htmlToMarkdown finds `display: none` after strings with parentheses and semicolons', () => {
	const image = `background: url("data:image/svg+xml;utf8,<svg>(;)")`;

	expect(htmlToMarkdown(`<p style='${image}; display: none; font-family: "A;B"'>a`)).toBe('');
	expect(htmlToMarkdown(`<p style='${image}; font-family: "A; display: none;"'>a`)).toBe('a\n');
	expect(htmlToMarkdown(`<p style='font-family:"a;display:none'>vis</p>`)).toBe('vis\n');
});
