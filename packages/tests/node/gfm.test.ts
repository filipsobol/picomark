import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml } from '@picomark/node';
import { readJson, renderBoth } from './helpers.ts';

type Example = { example: number; section: string; extension: string; markdown: string; html: string };
type Fixture = { source: string; markdown: string; html: string };

const examples: Example[] = readJson('gfm-spec.json');
const footnotes: Fixture[] = readJson('footnotes.json');

// Task list markup follows remark-gfm and remark-rehype instead of cmark-gfm, and like remark and GitHub, `ftp://`
// isn't linked.
const DIFFERENT = new Map([
	[
		628,
		'<p><a href="http://commonmark.org">http://commonmark.org</a></p>\n<p>(Visit <a href="https://encrypted.google.com/search?q=Markup+(business)">https://encrypted.google.com/search?q=Markup+(business)</a>)</p>\n<p>Anonymous FTP is available at ftp://foo.bar.baz.</p>\n',
	],
	[
		279,
		'<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" disabled> foo</li>\n' +
			'<li class="task-list-item"><input type="checkbox" checked disabled> bar</li>\n</ul>\n',
	],
	[
		280,
		'<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" checked disabled> foo\n' +
			'<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" disabled> bar</li>\n' +
			'<li class="task-list-item"><input type="checkbox" checked disabled> baz</li>\n</ul>\n</li>\n' +
			'<li class="task-list-item"><input type="checkbox" disabled> bim</li>\n</ul>\n',
	],
]);

for (const { example, section, extension, markdown, html } of examples) {
	test(`GFM ${example}: ${section}`, () => {
		expect(markdownToHtml(markdown, { allowDangerousHtml: true, tagFilter: extension === 'tagfilter' })).toBe(
			DIFFERENT.get(example) ?? html,
		);
	});
}

for (const { source, markdown, html } of footnotes) {
	test(`footnotes: ${source}`, () => {
		// rehype-stringify writes `&` in attributes as `&#x26;`; picomark uses `&amp;` everywhere.
		expect(markdownToHtml(markdown)).toBe(html.replaceAll('&#x26;', '&amp;'));
	});
}

test('gfm: false turns off every extension', () => {
	const input = '| a |\n| - |\n\n- [ ] t\n\n~~s~~ www.a.com x@y.com http://a.com\n\nn[^1]\n\n[^1]: d\n';

	// Without GFM, `[^1]: d` is a link reference definition.
	expect(markdownToHtml(input, { gfm: false })).toBe(
		'<p>| a |\n| - |</p>\n<ul>\n<li>[ ] t</li>\n</ul>\n' +
			'<p>~~s~~ www.a.com x@y.com http://a.com</p>\n<p>n<a href="d">^1</a></p>\n',
	);
});

test('the tag filter is off by default and covers raw HTML blocks and inline tags', () => {
	const input = '<script>\nx\n</script>\n\na <title>t</title> <xmp/> <b>\n';

	expect(markdownToHtml(input, { allowDangerousHtml: true })).toBe(
		input.replace('\n\na', '\n<p>a').replace('<b>\n', '<b></p>\n'),
	);
	expect(markdownToHtml(input, { allowDangerousHtml: true, tagFilter: true })).toBe(
		'&lt;script>\nx\n&lt;/script>\n<p>a &lt;title>t&lt;/title> &lt;xmp/> <b></p>\n',
	);
});

test('the tag filter covers its nine tags in any case and leaves other tags alone', () => {
	const TAGS = ['title', 'textarea', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'script', 'plaintext'];
	const filtered = TAGS.flatMap((tag) => [tag, tag.toUpperCase()]).map((tag) => `<${tag}></${tag}>`);

	expect(renderBoth('a ' + filtered.join(' '), { allowDangerousHtml: true, tagFilter: true })).toBe(
		`<p>a ${filtered.join(' ').replaceAll('<', '&lt;')}</p>\n`,
	);

	const other = 'a <p> <i>b</i> <s>c</s> </p> <scripts> <titlex> <style-x>';

	expect(renderBoth(other, { allowDangerousHtml: true, tagFilter: true })).toBe(`<p>${other}</p>\n`);
});

test('the tag filter treats `/` and the end of a block as the end of a tag name', () => {
	expect(
		renderBoth(
			'<div>\n<script/src=//e.example/x.js></script>\n<iframe/src=x><textarea/x><title/x><xmp/x>\n</div>',
			{ allowDangerousHtml: true, tagFilter: true },
		),
	).toBe(
		'<div>\n&lt;script/src=//e.example/x.js>&lt;/script>\n&lt;iframe/src=x>&lt;textarea/x>&lt;title/x>&lt;xmp/x>\n</div>\n',
	);
	expect(renderBoth('<div>\n<script', { allowDangerousHtml: true, tagFilter: true })).toBe('<div>\n&lt;script\n');
});

test('literal autolinks drop trailing punctuation and unbalanced parentheses', () => {
	expect(markdownToHtml('(www.a.com/x_(y)). http://a.b/c?d=e&f=g; www.a.com/&copy; x@y.co.')).toBe(
		'<p>(<a href="http://www.a.com/x_(y)">www.a.com/x_(y)</a>). <a href="http://a.b/c?d=e&amp;f=g">http://a.b/c?d=e&amp;f=g</a>; ' +
			'<a href="http://www.a.com/">www.a.com/</a>© <a href="mailto:x@y.co">x@y.co</a>.</p>\n',
	);
});

test('literal autolinks need a boundary and are not linked inside link text', () => {
	expect(markdownToHtml('xwww.a.com ahttp://a.com "http://a.com" _www.a.com_ [www.a.com](/u) [x www.a.com]')).toBe(
		'<p>xwww.a.com ahttp://a.com &quot;<a href="http://a.com">http://a.com</a>&quot; ' +
			'<em><a href="http://www.a.com">www.a.com</a></em> <a href="/u">www.a.com</a> ' +
			'[x <a href="http://www.a.com">www.a.com</a>]</p>\n',
	);
});

// Like in remark. GitHub links these URLs in files (`mode=markdown` in its API), but not in comments (`mode=gfm`).
test('literal autolinks link inside brackets that are no link or image', () => {
	expect(renderBoth('[ https://a.com')).toBe('<p>[ <a href="https://a.com">https://a.com</a></p>\n');
	expect(renderBoth('[see https://example.com/a and www.example.com]')).toBe(
		'<p>[see <a href="https://example.com/a">https://example.com/a</a> and ' +
			'<a href="http://www.example.com">www.example.com</a>]</p>\n',
	);
	expect(renderBoth('[www.a.com] ![www.a.com](/i)')).toBe(
		'<p>[<a href="http://www.a.com">www.a.com</a>] <img src="/i" alt="www.a.com" /></p>\n',
	);
	expect(renderBoth('[http://a.com [http://b.com](/u)]')).toBe(
		'<p>[<a href="http://a.com">http://a.com</a> <a href="/u">http://b.com</a>]</p>\n',
	);
	expect(renderBoth('[a] https://a.com')).toBe('<p>[a] <a href="https://a.com">https://a.com</a></p>\n');
	expect(renderBoth('[a@b.com]')).toBe('<p>[<a href="mailto:a@b.com">a@b.com</a>]</p>\n');
	// When the bracket becomes a link, the literal is its text, with escapes, references and emphasis.
	expect(renderBoth('[see http://a.com/\\]x](u)')).toBe('<p><a href="u">see http://a.com/]x</a></p>\n');
	expect(renderBoth('[x http://a.com/*b*&amp;c](u)')).toBe(
		'<p><a href="u">x http://a.com/<em>b</em>&amp;c</a></p>\n',
	);
	// Outside brackets, `www.` after a bracket still isn't linked, as in the spec and on GitHub.
	expect(renderBoth('\\[www.a.com ]www.a.com')).toBe('<p>[www.a.com ]www.a.com</p>\n');
});

test.each([
	// Brackets end the URL, except for a simple pair in it.
	[
		'[https://a.com/a[0]=1&b[c]]',
		'[<a href="https://a.com/a%5B0%5D=1&amp;b%5Bc%5D">https://a.com/a[0]=1&amp;b[c]</a>]',
	],
	['[https://a.com/a[0 1]]', '[<a href="https://a.com/a">https://a.com/a</a>[0 1]]'],
	['[https://a.com/a[0<1]]', '[<a href="https://a.com/a">https://a.com/a</a>[0&lt;1]]'],
	['[https://a.com/a[b[0]]]', '[<a href="https://a.com/a">https://a.com/a</a>[b[0]]]'],
	['[https://a.com/a[0', '[<a href="https://a.com/a">https://a.com/a</a>[0'],
	['[http://a_b[www.a.com]]', '[http://a_b[<a href="http://www.a.com">www.a.com</a>]]'],
	['[https://a.com/x][foo]', '[<a href="https://a.com/x">https://a.com/x</a>][foo]'],
	['[https://a.com/x[b](c)]', '[<a href="https://a.com/x">https://a.com/x</a><a href="c">b</a>]'],
	['[https://a.com/x![b](c)]', '[<a href="https://a.com/x">https://a.com/x</a><img src="c" alt="b" />]'],
	['[[a](b) https://c.d]', '[<a href="b">a</a> <a href="https://c.d">https://c.d</a>]'],
	// So does a backslash, but only if it escapes something.
	['[https://a.com/\\]x]', '[<a href="https://a.com/">https://a.com/</a>]x]'],
	['[https://a.com/a\\b]', '[<a href="https://a.com/a%5Cb">https://a.com/a\\b</a>]'],
	// And so do code and emphasis, but not a `*`, `_` or `~` that stays text.
	['[https://a.com/`b`]', '[<a href="https://a.com/">https://a.com/</a><code>b</code>]'],
	['[https://a.com/*b*c]', '[<a href="https://a.com/">https://a.com/</a><em>b</em>c]'],
	['[*https://a.com/x*y]', '[<em><a href="https://a.com/x">https://a.com/x</a></em>y]'],
	['[https://a.com/*/~b_c.js]', '[<a href="https://a.com/*/~b_c.js">https://a.com/*/~b_c.js</a>]'],
	['[*https://a.com/a[0*]]', '[<em><a href="https://a.com/a">https://a.com/a</a>[0</em>]]'],
	['[_https://a.com_-b]', '[<em><a href="https://a.com">https://a.com</a></em>-b]'],
	['[_www.a_.b.c]', '[<em><a href="http://www.a">www.a</a></em>.b.c]'],
])('what ends a literal autolink inside brackets: %j', (markdown, html) => {
	expect(renderBoth(markdown)).toBe(`<p>${html}</p>\n`);
});

test('strikethrough needs equal runs of one or two tildes', () => {
	expect(markdownToHtml('~a~ ~~b~~ ~~~c~~~ ~d~~ e a~~b~~c')).toBe(
		'<p><del>a</del> <del>b</del> ~~~c~~~ ~d~~ e a<del>b</del>c</p>\n',
	);
});

test('tables end at a blank line or another block and fill or drop cells', () => {
	expect(markdownToHtml('| a | b |\n|:-|-:|\n| 1 |\n| 2 | 3 | 4 |\n> q')).toBe(
		'<table>\n<thead>\n<tr>\n<th align="left">a</th>\n<th align="right">b</th>\n</tr>\n</thead>\n<tbody>\n' +
			'<tr>\n<td align="left">1</td>\n<td align="right"></td>\n</tr>\n<tr>\n<td align="left">2</td>\n<td align="right">3</td>\n</tr>\n' +
			'</tbody>\n</table>\n<blockquote>\n<p>q</p>\n</blockquote>\n',
	);
	// The header must match the delimiter row's cell count. Like on GitHub, a header line indented like code still counts.
	expect(markdownToHtml('a | b\n| - |\n')).toBe('<p>a | b\n| - |</p>\n');
	expect(markdownToHtml('x\n    | a |\n| - |\n')).toBe(
		'<p>x</p>\n<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n</table>\n',
	);
	// Like remark and markdown-it, a lone `|` is a row with one empty cell.
	expect(renderBoth('a\n|-\nb\n  | \n')).toBe(
		'<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>b</td>\n</tr>\n<tr>\n<td></td>\n</tr>\n</tbody>\n</table>\n',
	);
});

test('task list markers need content and only start the first paragraph', () => {
	expect(markdownToHtml('- [ ]\n- [x]foo\n- a [ ] b\n- [X]\n  next')).toBe(
		'<ul class="contains-task-list">\n<li>[ ]</li>\n<li>[x]foo</li>\n<li>a [ ] b</li>\n' +
			'<li class="task-list-item"><input type="checkbox" checked disabled> next</li>\n</ul>\n',
	);
});

test('task markers come after link reference definitions', () => {
	expect(markdownToHtml('- [x] [a]: /url\n\n[a]')).toBe(
		'<ul class="contains-task-list">\n' +
			'<li class="task-list-item"><input type="checkbox" checked disabled> [a]: /url</li>\n</ul>\n<p>[a]</p>\n',
	);
});

test('footnote definitions in containers do not affect layout', () => {
	expect(markdownToHtml('- [^a]: note')).toBe('<ul>\n<li></li>\n</ul>\n');
	// A nested definition doesn't keep back references out of the final paragraph.
	expect(markdownToHtml('x[^a]\n\n[^a]: text\n    [^b]: hidden')).toContain(
		'<p>text <a href="#user-content-fnref-a"',
	);
});

test('NUL in a footnote label matches U+FFFD, like remark', () => {
	const html = markdownToHtml('x[^a\0] y[^a\uFFFD]\n\n[^a\0]: n');

	expect(html).toContain('<a href="#user-content-fn-a%EF%BF%BD" id="user-content-fnref-a%EF%BF%BD-2"');
	expect(html).toContain('<li id="user-content-fn-a%EF%BF%BD">');
});

test('Unicode whitespace ends literal autolinks', () => {
	expect(markdownToHtml('www.a.com\u00a0b http://a.com/x\u2003y')).toBe(
		'<p><a href="http://www.a.com">www.a.com</a>\u00a0b <a href="http://a.com/x">http://a.com/x</a>\u2003y</p>\n',
	);
	expect(markdownToHtml('www.a.com\u2028b www.a.com\ufeffc')).toBe(
		'<p><a href="http://www.a.com">www.a.com</a>\u2028b <a href="http://www.a.com">www.a.com</a>\ufeffc</p>\n',
	);
});

test('ASCII whitespace ends literal autolinks', () => {
	for (const space of ['\t', '\n', '\v', '\f']) {
		expect(markdownToHtml(`www.a.com${space}b`)).toBe(`<p><a href="http://www.a.com">www.a.com</a>${space}b</p>\n`);
	}
});

test('tables pad every short row', () => {
	const table = (rows: number) => '|' + 'a|'.repeat(1000) + '\n|' + '-|'.repeat(1000) + '\n' + 'x\n'.repeat(rows);
	const html = renderBoth(table(100));

	expect(html.split('<tr>').length - 1).toBe(1 + 100);
	expect(html.split('<td></td>').length - 1).toBe(100 * 999);
});

test("footnote reference ids skip numbers that give another footnote's id", () => {
	const markdown = '[^a] [^a] [^a-2]\n\n[^a]: x\n\n[^a-2]: y';
	const html = renderBoth(markdown);

	expect(html.match(/id="user-content-fnref-[^"]+"/g)).toStrictEqual([
		'id="user-content-fnref-a"',
		'id="user-content-fnref-a-3"',
		'id="user-content-fnref-a-2"',
	]);
	expect(html).toContain(
		'href="#user-content-fnref-a-3" data-footnote-backref="" aria-label="Back to reference 1-2"',
	);

	const hast = JSON.stringify(markdownToHast(markdown));

	expect(hast).toContain('"id":"user-content-fnref-a-3"');
	expect(hast).toContain('"href":"#user-content-fnref-a-3"');
});

test('footnotes whose labels give the same id get different ids', () => {
	const markdown = '[^%]: one\n[^%25]: two\n\n[^%] [^%25] [^%]';
	const html = renderBoth(markdown);
	const ids = html.match(/ id="[^"]+"/g)!;

	expect(new Set(ids).size).toBe(ids.length);
	expect(html).toContain('<li id="user-content-fn-%25-2">');

	const hast = JSON.stringify(markdownToHast(markdown));

	expect(hast).toContain('"id":"user-content-fn-%25-2"');
	expect(hast).toContain('"href":"#user-content-fn-%25-2"');
});
