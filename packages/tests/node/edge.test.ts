import { expect, test } from 'vitest';
import { frontmatter, markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { renderBoth } from './helpers.ts';
import type { Plugin } from '@picomark/node';

test('an interrupting list item can start with indented code', () => {
	expect(markdownToHtml('a\n-     b\n')).toBe('<p>a</p>\n<ul>\n<li>\n<pre><code>b\n</code></pre>\n</li>\n</ul>\n');
});

test("a standalone inline tag lazily continues a quoted paragraph, as the spec's laziness rule says", () => {
	expect(renderBoth('> a\n<x>\n', { allowDangerousHtml: true })).toBe('<blockquote>\n<p>a\n<x></p>\n</blockquote>\n');
	expect(renderBoth('- a\n<span>', { allowDangerousHtml: true })).toBe('<ul>\n<li>a\n<span></li>\n</ul>\n');
	expect(markdownToHtml('> a\n> <x>', { allowDangerousHtml: true })).toBe(
		'<blockquote>\n<p>a\n<x></p>\n</blockquote>\n',
	);
	// Other HTML block types still interrupt, and a new container starts fresh.
	expect(markdownToHtml('> a\n<div>\n', { allowDangerousHtml: true })).toBe(
		'<blockquote>\n<p>a</p>\n</blockquote>\n<div>\n',
	);
	expect(markdownToHtml('> a\n- <x>\n', { allowDangerousHtml: true })).toBe(
		'<blockquote>\n<p>a</p>\n</blockquote>\n<ul>\n<li>\n<x>\n</li>\n</ul>\n',
	);
});

test('a list goes on after an inline tag that lazily continues its item, like commonmark.js, markdown-it and remark', () => {
	// GitHub ends the list instead, and its HTML block takes in the next item.
	expect(renderBoth('- a\n<b>\n- c', { allowDangerousHtml: true })).toBe(
		'<ul>\n<li>a\n<b></li>\n<li>c</li>\n</ul>\n',
	);
});

test('only whole names of block tags start HTML blocks that can interrupt a paragraph', () => {
	const starts = (tag: string) =>
		markdownToHtml('a\n' + tag, { allowDangerousHtml: true }) === '<p>a</p>\n' + tag + '\n';

	for (const tag of ['<p>', '</UL', '<Address x', '<track/>', '<h1>', '<h6>', '<PRE>', '<textarea']) {
		expect(starts(tag), tag).toBe(true);
	}

	for (const tag of ['<h7>', '<pa>', '<p-a>', '<dd"', '<tr/', '<pre/>', '</script>', '< p>', '<>', '<a>']) {
		expect(starts(tag), tag).toBe(false);
	}
});

test('a percent sign is kept in URLs before two ASCII letters or digits, as in remark', () => {
	expect(markdownToHtml('[a](%zz) [b](%2g) [c](%a) [d](%2F) [e](a%) <http://a.b/%zz> www.a.b/%zz')).toBe(
		'<p><a href="%zz">a</a> <a href="%2g">b</a> <a href="%25a">c</a> <a href="%2F">d</a> <a href="a%25">e</a> ' +
			'<a href="http://a.b/%zz">http://a.b/%zz</a> <a href="http://www.a.b/%zz">www.a.b/%zz</a></p>\n',
	);
	expect(markdownToHast('[a](%z)')).toMatchObject({ children: [{ children: [{ properties: { href: '%25z' } }] }] });
});

test('whitespace-only lines in a fence keep what deep containers leave of them', () => {
	const input = '- - - ```\n\n  \n          \n\t\t\t\n> a\n>\n';
	const html =
		'<ul>\n<li>\n<ul>\n<li>\n<ul>\n<li>\n<pre><code>\n\n    \n  \t\n</code></pre>\n</li>\n</ul>\n</li>\n</ul>\n</li>\n</ul>\n' +
		'<blockquote>\n<p>a</p>\n</blockquote>\n';

	expect(renderBoth(input)).toBe(html);
});

test('CRLF, CR and NUL work in prose, destinations, code and raw HTML', () => {
	expect(
		markdownToHtml('a\0b\r\n\r[link](<a\0b>)\r\n\r\n`x\0y`\r\r<div>\0</div>', { allowDangerousHtml: true }),
	).toBe('<p>a�b</p>\n<p><a href="a%EF%BF%BDb">link</a></p>\n<p><code>x�y</code></p>\n<div>�</div>\n');
});

test('a leading byte order mark is skipped, like remark', () => {
	expect(renderBoth('\uFEFF# a')).toBe('<h1>a</h1>\n');
	expect(markdownToMdast('\uFEFF# a').position).toStrictEqual({
		start: { line: 1, column: 1, offset: 0 },
		end: { line: 1, column: 4, offset: 3 },
	});
	expect(markdownToMarkdown('\uFEFF---\na\n---\n# b')).toBe('---\na\n---\n\n# b\n');
	// Only one, and only at the start.
	expect(markdownToHtml('\uFEFF\uFEFFa\uFEFF')).toBe('<p>\uFEFFa\uFEFF</p>\n');
});

test('named references require an exact name and a semicolon', () => {
	expect(markdownToHtml('&notin; &notit; &notin &amp;copy; &Afr;&NotEqualTilde;')).toBe(
		'<p>∉ &amp;notit; &amp;notin &amp;copy; 𝔄≂̸</p>\n',
	);

	const tail = 'more text after a long character reference';

	expect(markdownToHtml(`&CounterClockwiseContourIntegral; ${tail}`)).toBe(`<p>∳ ${tail}</p>\n`);

	const link = '<p><a href="/%C2%A9&amp;copy" title="∉ &amp;notit;">text</a></p>\n';

	expect(markdownToHtml('[text](/&copy;&copy "&notin; &notit;")')).toBe(link);
	expect(markdownToHtml('[text]\n\n[text]: /&copy;&copy "&notin; &notit;"')).toBe(link);
});

test('reference names match case-insensitively and do not leak between renders', () => {
	expect(markdownToHtml('[straße]\n\n[STRASSE]: /street')).toBe('<p><a href="/street">straße</a></p>\n');
	expect(markdownToHtml('[straße]')).toBe('<p>[straße]</p>\n');
});

test('reference and footnote labels keep dotless i apart from i, like cmark', () => {
	expect(renderBoth('[text][ı]\n\n[I]: /url')).toBe('<p>[text][ı]</p>\n');
	expect(renderBoth('[FIQ]: /a\n\n[Fıq]: /b\n\n[a][fiq] [b][fıQ]')).toBe(
		'<p><a href="/a">a</a> <a href="/b">b</a></p>\n',
	);
	expect(renderBoth('x[^ı]\n\n[^I]: n')).toBe('<p>x[^ı]</p>\n');
	expect(renderBoth('[XıY]: /u\n\n[xıy] [xy]')).toBe('<p><a href="/u">xıy</a> [xy]</p>\n');

	// markdownToHast resolves them as markdownToHtml does, unlike remark-rehype, which uppercases identifiers.
	const both = '[I]: /b\n[ı]: /a\n\n[x][ı]';

	expect(markdownToHtml(both)).toBe('<p><a href="/a">x</a></p>\n');
	expect(markdownToHast(both)).toMatchObject({ children: [{ children: [{ properties: { href: '/a' } }] }] });

	const notes = JSON.stringify(markdownToHast('x[^ı]\n\n[^I]: b\n[^ı]: a').children[2]);

	expect(notes).toContain('"value":"a "');
	expect(notes).not.toContain('"value":"b "');
});

test('a footnote reference in an image description adds the footnotes section, as on GitHub', () => {
	const input = '![a[^1]](x.png)\n\n[^1]: note\n';

	expect(markdownToHtml(input)).toMatch(
		/^<p><img src="x.png" alt="a" \/><\/p>\n<section data-footnotes class="footnotes">/,
	);
	// markdownToHast follows remark-rehype, which leaves the section out.
	expect(markdownToHast(input).children).toHaveLength(1);
});

test('a quoted string after whitespace in a link is its destination, not a title', () => {
	expect(renderBoth('[a]( "t") [b]( "t u")')).toBe('<p><a href="%22t%22">a</a> [b]( &quot;t u&quot;)</p>\n');
});

test('URLs encode astral characters as UTF-8 and lone surrogates as U+FFFD', () => {
	expect(renderBoth('[a](\uD800) [b](<x\uDC00>)')).toBe(
		'<p><a href="%EF%BF%BD">a</a> <a href="x%EF%BF%BD">b</a></p>\n',
	);
	expect(renderBoth('[a](😀) <http://a.co/😀> https://a.co/😀')).toBe(
		'<p><a href="%F0%9F%98%80">a</a> <a href="http://a.co/%F0%9F%98%80">http://a.co/😀</a> ' +
			'<a href="https://a.co/%F0%9F%98%80">https://a.co/😀</a></p>\n',
	);
});

test('link labels hold up to 999 code points, as in the spec', () => {
	for (const character of ['a', '😀']) {
		const link = (length: number) => {
			const label = character.repeat(length);

			return renderBoth(`[x][${label}]\n\n[${label}]: /u`);
		};

		expect(link(999)).toBe('<p><a href="/u">x</a></p>\n');
		expect(link(1000)).not.toContain('href');
	}

	// Also when whitespace that matching collapses makes the label short enough.
	const spaced = `a${' '.repeat(1200)}b`;

	expect(renderBoth(`[a b]: /u\n\n[${spaced}] [x][${spaced}]`)).not.toContain('href');
});

test('link destinations hold up to 32 levels of parentheses and no controls', () => {
	const nested = (depth: number) => renderBoth(`[a](${'('.repeat(depth)}${')'.repeat(depth)})`);

	expect(nested(32)).toContain('href');
	expect(nested(33)).not.toContain('href');
	expect(renderBoth('[a](b\x7Fc)')).toBe('<p>[a](b\x7Fc)</p>\n');
});

test('a title in parentheses holds `(` only after a backslash', () => {
	expect(renderBoth('[a](/u (b(c))')).toBe('<p>[a](/u (b(c))</p>\n');
	expect(renderBoth('[a](/u (b\\(c))')).toBe('<p><a href="/u" title="b(c">a</a></p>\n');
});

test('self-closing raw text tags start an HTML block', () => {
	expect(renderBoth('<pre/>\n*a*\n\n<script/>\n*b*\n', { allowDangerousHtml: true })).toBe(
		'<pre/>\n*a*\n<script/>\n*b*\n',
	);
});

test('deeply nested brackets and large emphasis runs render without recursion', () => {
	const depth = 10_000;
	const labels = '['.repeat(depth) + 'x' + ']'.repeat(depth);

	expect(markdownToHtml(labels)).toBe('<p>' + labels + '</p>\n');

	const opened = '<strong>'.repeat(depth);
	const closed = '</strong>'.repeat(depth);
	const markers = '*'.repeat(depth * 2);

	expect(markdownToHtml(markers + 'x' + markers)).toBe('<p>' + opened + 'x' + closed + '</p>\n');
});

test('nested items reuse indentation across a partial tab', () => {
	expect(markdownToHtml('- - - x\n\t\ty\n')).toBe(
		'<ul>\n<li>\n'.repeat(2) + '<ul>\n<li>x\ny</li>\n</ul>\n' + '</li>\n</ul>\n'.repeat(2),
	);
});

test('invalid reference suffixes do not suppress a shortcut, but undefined labels do', () => {
	const definition = '\n\n[foo]: /url';

	expect(markdownToHtml('[foo][ ]' + definition)).toBe('<p><a href="/url">foo</a>[ ]</p>\n');
	expect(markdownToHtml('[foo][]' + definition)).toBe('<p><a href="/url">foo</a></p>\n');
	expect(markdownToHtml('[foo][missing]' + definition)).toBe('<p>[foo][missing]</p>\n');
});

test("an autolink doesn't prevent a surrounding link or image, as in the spec and remark", () => {
	expect(markdownToHtml('[<https://example.com>](outer)')).toBe(
		'<p><a href="outer"><a href="https://example.com">https://example.com</a></a></p>\n',
	);
	expect(markdownToHtml('![<https://example.com>](image.png)')).toBe(
		'<p><img src="image.png" alt="https://example.com" /></p>\n',
	);
});

test('form feed in an unquoted attribute does not prevent a raw HTML block', () => {
	const input = '<x a=b\f>\n*text*\n';

	expect(markdownToHtml(input, { allowDangerousHtml: true })).toBe(input);
});

test('blank runs keep list boundaries and preserve code and raw HTML', () => {
	expect(markdownToHtml('- + x\n\n \t\nend\n')).toBe(
		'<ul>\n<li>\n<ul>\n<li>x</li>\n</ul>\n</li>\n</ul>\n<p>end</p>\n',
	);
	expect(markdownToHtml('- ```\n\n \t\n  ```\n')).toBe('<ul>\n<li>\n<pre><code>\n  \n</code></pre>\n</li>\n</ul>\n');
	expect(markdownToHtml('<!-- a\n\n \t\n-->\n', { allowDangerousHtml: true })).toBe('<!-- a\n\n \t\n-->\n');
});

test('trees have LF line endings, also in titles, labels, code, HTML and frontmatter', () => {
	const input =
		'---\r\na\r\rb\r\n---\r\n[a](/u "t\r\n  u") <b\r\nc> `d\re` [c\r\n  d][]\r\n```\r\nx\r\ny\r\n```\r\n[c d]: /w "p\r\nq"\r\n';

	expect(JSON.stringify(markdownToMdast(input))).not.toContain('\\r');
	expect(markdownToMdast('[c\r\n  d]: /w').children[0].label).toBe('c\nd');
	expect(markdownToMarkdown(input)).not.toContain('\r');
	expect(markdownToMarkdown('a\r\nb\r\n\r\nc\r\n')).toBe('a\nb\n\nc\n');
	expect(frontmatter(input)!.value).toBe('a\n\nb');
	expect(renderBoth('[a](/u "t\r\nu") ![b\r\nc](/v)')).toBe(
		'<p><a href="/u" title="t\nu">a</a> <img src="/v" alt="b\nc" /></p>\n',
	);
	// Positions are offsets in the input.
	expect(markdownToMdast('a\r\nb\r\n\r\nc').children[1].position!.start.offset).toBe(8);
	expect(markdownToMdast('a&#13;b').children[0].children![0].value).toBe('a\rb');
	expect(JSON.stringify(markdownToMdast('`\0` <b\0>\n\n<b>\0\n\n    \0'))).not.toContain('\\u0000');
});

test('raw HTML that only a closing tag ends spans the blank lines it keeps, like remark', () => {
	// Each case: the input, the HTML node's start and end offset, and its container's end offset.
	const cases: [string, number, number, number][] = [
		['* <!--\n\nb', 2, 7, 7],
		['* <!--\n\n\nb', 2, 8, 8],
		['> <?\n>\nb', 2, 6, 6],
		['[^a]: <script>\n\nb', 6, 15, 15],
	];

	for (const [input, start, end, container] of cases) {
		const first = markdownToMdast(input).children[0];
		const parent = first.type === 'list' ? first.children![0] : first;
		const node = parent.children![0];

		expect(node.position, JSON.stringify(input)).toMatchObject({ start: { offset: start }, end: { offset: end } });
		expect(parent.position!.end.offset, JSON.stringify(input)).toBe(container);
	}
});

test('an empty item after an item with only a definition spans its marker', () => {
	const items = markdownToMdast('- [x]: /u\n-\n').children[0].children!;

	expect(items[1].position).toMatchObject({ start: { offset: 10 }, end: { offset: 11 } });
});

test("a lone `-` after only definitions is text, as an empty item can't interrupt their paragraph", () => {
	expect(renderBoth('[x]: /u\n-')).toBe('<p>-</p>\n');
	expect(renderBoth('- [x]: /u\n  -\n')).toBe('<ul>\n<li>-</li>\n</ul>\n');
});

test('a definition after or before a blank line in a list item makes the list loose, as in the spec and remark', () => {
	const loose = '<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>\n';

	for (const markdown of ['- a\n- b\n\n  [x]: /u\n', '- [x]: /u\n\n  a\n- b\n']) {
		expect(renderBoth(markdown)).toBe(loose);
	}

	// Without a blank line, or with the definition outside the list, it stays tight.
	expect(renderBoth('- [x]: /u\n  a\n- b\n')).toBe('<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n');
	expect(renderBoth('- a\n- b\n\n[x]: /u\n')).toBe('<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n');
});

test('lists in footnotes are tight, loose and `spread` like other lists', () => {
	const list = (markdown: string) => markdownToMdast(markdown).children[1].children![0];

	// A blank line between items spreads the list, where remark spreads the item.
	const loose = 'r[^f]\n\n[^f]: - a\n\n    - b\n';

	expect(renderBoth(loose)).toContain('<ul>\n<li>\n<p>a</p>\n</li>');
	expect(list(loose)).toMatchObject({ spread: true, children: [{ spread: false }, { spread: false }] });

	// One after the list spreads nothing, where remark spreads the item.
	const tight = 'r[^f]\n\n[^f]: - c\n\n    > q\n';

	expect(renderBoth(tight)).toContain('<ul>\n<li>c</li>\n</ul>');
	expect(list(tight)).toMatchObject({ spread: false, children: [{ spread: false }] });
});

test('blank lines in a fence, or after an empty item with nothing after it, keep a list tight', () => {
	for (const [markdown, html] of [
		['-\n  ```\n  - c\n\n- a\n', '<ul>\n<li>\n<pre><code>- c\n\n</code></pre>\n</li>\n<li>a</li>\n</ul>\n'],
		['-\n-\n\n\n\n', '<ul>\n<li></li>\n<li></li>\n</ul>\n'],
	]) {
		expect(renderBoth(markdown), markdown).toBe(html);
		expect(markdownToMdast(markdown).children, markdown).toMatchObject([
			{ type: 'list', spread: false, children: [{ spread: false }, { spread: false }] },
		]);
	}
});

test('tabs that containers partly use, tables after a paragraph and lazy lines keep their content', () => {
	expect(renderBoth('-\t\tx\n~~~\na')).toBe(
		'<ul>\n<li>\n<pre><code>  x\n</code></pre>\n</li>\n</ul>\n<pre><code>a\n</code></pre>\n',
	);
	expect(renderBoth('>10. ```\n>\t\n> x')).toBe(
		'<blockquote>\n<ol start="10">\n<li>\n<pre><code>\n</code></pre>\n</li>\n</ol>\n<p>x</p>\n</blockquote>\n',
	);
	expect(renderBoth('[a]: /u\n>\t> a\n>     >\n-->', { breaks: true })).toBe(
		'<blockquote>\n<blockquote>\n<p>a<br />\n&gt;<br />\n--&gt;</p>\n</blockquote>\n</blockquote>\n',
	);

	const table = 'x\na\nb | c\n-|-';

	expect(renderBoth(table)).toBe(
		'<p>x\na</p>\n<table>\n<thead>\n<tr>\n<th>b</th>\n<th>c</th>\n</tr>\n</thead>\n</table>\n',
	);
	expect(markdownToMdast(table).children).toMatchObject([
		{ type: 'paragraph', position: { start: { offset: 0 }, end: { offset: 3 } } },
		{ type: 'table', position: { start: { offset: 4 }, end: { offset: 13 } } },
	]);
});

test("a blank line ends an empty list item, however far it's indented, as in the spec", () => {
	for (const markdown of ['-\n   \n  foo\n', '-\n\t\n  foo\n', '1.\n   \n   foo\n']) {
		expect(renderBoth(markdown), markdown).toMatch(/<li><\/li>\n<\/[ou]l>\n<p>foo<\/p>\n$/);
	}

	expect(markdownToMdast('-\n   \n  foo\n').children.map((node) => node.type)).toStrictEqual(['list', 'paragraph']);
	// An item that held only definitions isn't empty, but its next paragraph isn't its first, so it gets no checkbox.
	expect(renderBoth('- [x]: /u\n\n\n  a\n- b\n')).toBe('<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>\n');
	expect(renderBoth('- [a]: /u\n\n  [ ] t\n')).toBe('<ul>\n<li>\n<p>[ ] t</p>\n</li>\n</ul>\n');
	expect(renderBoth('- [x]: /u\n   \n   \n  a\n')).toBe('<ul>\n<li>\n<p>a</p>\n</li>\n</ul>\n');
});

test.each([
	// Destinations, titles and character references.
	['[a](\0) [b](\\\\)', '<p><a href="%EF%BF%BD">a</a> <a href="%5C">b</a></p>\n'],
	['&#x110000; &#9999999;', '<p>\uFFFD \uFFFD</p>\n'],
	['[a](  b  )', '<p><a href="b">a</a></p>\n'],
	['[a](<b<) [a](b( "t") [a](<b>"t")', '<p>[a](&lt;b&lt;) [a](b( &quot;t&quot;) [a](<b>&quot;t&quot;)</p>\n'],
	['a )[x](<y', '<p>a )[x](&lt;y</p>\n'],
	['a )[x](y(', '<p>a )[x](y(</p>\n'],
	['[a]: b (t(\n\n[a]', '<p>[a]: b (t(</p>\n<p>[a]</p>\n'],
	[`[\na]: ${'('.repeat(33)}b\n\n[a]`, `<p>[\na]: ${'('.repeat(33)}b</p>\n<p>[a]</p>\n`],
	// Labels.
	['[aß]\n\n[aẞ]: /u', '<p><a href="/u">aß</a></p>\n'],
	['[a  b]: /u\n\n[a b]', '<p><a href="/u">a b</a></p>\n'],
	['[\0]: /u\n\n[\0]', '<p><a href="/u">\uFFFD</a></p>\n'],
	['[ẞı]: /u\n\n[ssı]', '<p><a href="/u">ssı</a></p>\n'],
	['[foo][ba[r]\n\n[foo]: /u', '<p><a href="/u">foo</a>[ba[r]</p>\n'],
	[`[x][${'a'.repeat(1000)}]\n\n[x]: /x`, `<p><a href="/x">x</a>[${'a'.repeat(1000)}]</p>\n`],
	// Raw HTML with line endings in its tags.
	['x </a\n\t>', '<p>x </a\n></p>\n'],
	['x <a  \n  b="c">', '<p>x <a  \nb="c"></p>\n'],
	['x <a \n  b>', '<p>x <a \nb></p>\n'],
	['x <a b\n=c>', '<p>x <a b\n=c></p>\n'],
	['x <a b=\n  c>', '<p>x <a b=\nc></p>\n'],
	['x <a b=\n"c">', '<p>x <a b=\n"c"></p>\n'],
	['x <a\n/>', '<p>x <a\n/></p>\n'],
	['</a\nx>', '<p>&lt;/a\nx&gt;</p>\n'],
	['x <a b\n"x"=c>', '<p>x &lt;a b\n&quot;x&quot;=c&gt;</p>\n'],
	['x <a b="\0">', '<p>x <a b="\uFFFD"></p>\n'],
	['<pre', '<pre\n'],
	['<div', '<div\n'],
	['a\n<h1>b', '<p>a</p>\n<h1>b\n'],
	['<a> x', '<p><a> x</p>\n'],
	// Escapes and emphasis next to whitespace.
	['\\\u007F', '<p>\\\u007F</p>\n'],
	['*a\t*', '<p>*a\t*</p>\n'],
	['_a_\tb', '<p><em>a</em>\tb</p>\n'],
	['*\fa*', '<p>*\fa*</p>\n'],
])('markdownToHtml renders %j', (markdown, html) => {
	expect(renderBoth(markdown, { allowDangerousHtml: true })).toBe(html);
});

test('breaks option turns soft line breaks into hard breaks across all outputs', () => {
	const noop = { name: 'noop' };

	const html = (markdown: string): string => {
		const direct = markdownToHtml(markdown, { breaks: true });

		expect(liteToHtml(markdown, { breaks: true })).toBe(direct);
		expect(markdownToHtml(markdown, { breaks: true, plugins: [noop] })).toBe(direct);

		return direct;
	};

	expect(html('a \n  b\r\nc\rd')).toBe('<p>a<br />\nb<br />\nc<br />\nd</p>\n');
	expect(html('Foo\nbar\n===\n\n> *a\n> b* [c\nd](u)\n\n- e\n  f')).toBe(
		'<h1>Foo<br />\nbar</h1>\n<blockquote>\n<p><em>a<br />\nb</em> <a href="u">c<br />\nd</a></p>\n</blockquote>\n<ul>\n<li>e<br />\nf</li>\n</ul>\n',
	);
	expect(html('a&#10;b')).toBe('<p>a\nb</p>\n');
	expect(html('a\nb ![c](u)')).toBe('<p>a<br />\nb <img src="u" alt="c" /></p>\n');
	// Breaks of an earlier paragraph must not turn escaped text in this image description into source.
	expect(html('a\nb\n\n![" onerror=x](u)')).toBe(
		'<p>a<br />\nb</p>\n<p><img src="u" alt="&quot; onerror=x" /></p>\n',
	);
	expect(html('![a\n![b\nc](u)\nd](v)\ne [f\ng]')).toBe(
		'<p><img src="v" alt="a\nb\nc\nd" /><br />\ne [f<br />\ng]</p>\n',
	);

	const untouched = '```\na\nb\n```\n\n<div>\na\nb\n</div>\n\n`a\nb` <span\nid="x"> ![a\nb](u) c\\\nd  \ne';

	expect(html(untouched)).toBe(markdownToHtml(untouched));
	expect(markdownToMdast('*a*\nb\n*c*', { breaks: true, position: false }).children).toEqual([
		{
			type: 'paragraph',
			children: [
				{ type: 'emphasis', children: [{ type: 'text', value: 'a' }] },
				{ type: 'break' },
				{ type: 'text', value: 'b' },
				{ type: 'break' },
				{ type: 'emphasis', children: [{ type: 'text', value: 'c' }] },
			],
		},
	]);
	expect(markdownToMdast('a \r\n b', { breaks: true }).children[0].children).toMatchObject([
		{ type: 'text', position: { start: { offset: 0 }, end: { offset: 1 } } },
		{ type: 'break', position: { start: { offset: 2 }, end: { offset: 4 } } },
		{ type: 'text', position: { start: { offset: 5 }, end: { offset: 6 } } },
	]);
	expect(markdownToMarkdown('a\nb', { breaks: true })).toBe('a\\\nb\n');
	expect(markdownToHast('a\nb', { breaks: true }).children[0]).toMatchObject({
		children: [
			{ type: 'text', value: 'a' },
			{ type: 'element', tagName: 'br' },
			{ type: 'text', value: '\n' },
			{ type: 'text', value: 'b' },
		],
	});

	// Plugins see break nodes when they inspect children or run inline visitors.
	const types: string[] = [];
	const inspect: Plugin = {
		name: 'inspect',
		after(root, ctx) {
			for (const heading of ctx.descendants(root, 'heading')) {
				types.push(heading.children.map((child) => child.type).join());
			}
		},
	};

	expect(markdownToHtml('A\nb\n===\n\nc\nd', { breaks: true, plugins: [inspect] })).toBe(
		'<h1>A<br />\nb</h1>\n<p>c<br />\nd</p>\n',
	);
	expect(types).toEqual(['text,break,text']);
});

test('NUL becomes U+FFFD before parsing, also in ctx.source', () => {
	let source = '';
	const plugin: Plugin = {
		name: 'source',
		before(_, ctx) {
			source = ctx.source;
		},
	};

	expect(renderBoth('https://\0a.co')).toBe('<p><a href="https://%EF%BF%BDa.co">https://\uFFFDa.co</a></p>\n');
	markdownToHtml('a\0', { plugins: [plugin] });
	expect(source).toBe('a\uFFFD');
});
