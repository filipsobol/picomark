import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import { checkEscaping, checkSafe } from '../fuzz/escape.ts';
import { fuzzers, gained, repeatsIds, sameSpelling } from '../fuzz/fuzz.ts';
import { checkPositions } from '../fuzz/positions.ts';
import type { MdastNode } from '@picomark/node';

// The fuzzers' oracles must reject wrong answers, or a fuzzer could pass everything. Each case starts from a correct
// answer, which must pass, and changes one thing, which must be reported.

test.each<[string, string, string]>([
	['a', '[a](http://x.co)', 'link:http://x.co'],
	['a', '![a](i)', 'image:i'],
	['a', 'a <b>c</b>', 'html:<b>'],
	['a', 'a\n\n[x]: /u', 'definition:/u'],
	['a', '---\nx: 1\n---\na', 'frontmatter:x: 1'],
	['a', '# a', 'node:heading'],
	['a', '> a', 'node:blockquote'],
	['a', '~~a~~', 'node:delete'],
	['a', '*a*', 'node:emphasis'],
	['a', '**a**', 'node:strong'],
	['\\[x]\n\n[x]: /u', '[x]\n\n[x]: /u', 'link:/u'],
	['[a](u)', '[a](u "t")', 'title:t'],
	['a\\[^x]\n\n[^x]: n', 'a[^x]\n\n[^x]: n', 'node:footnoteReference'],
])('gained() reports what %j gains as %j', (before, after, problem) => {
	expect(gained(markdownToMdast(before), markdownToMdast(before))).toBeUndefined();
	expect(gained(markdownToMdast(before), markdownToMdast(after))).toContain(problem);
});

// Blocks in a cell are written with `<br>` around them, rows and cells in a cell too.
test.each(['<table><tr><td><p>a<p>b</table>', '<del><table><tr><td>a<td>b</table></del>'])(
	'gained() allows the `<br>` that htmlToMarkdown writes for %j, and no more',
	(html) => {
		const markdown = htmlToMarkdown(html);

		expect(gained(htmlToMdast(html), markdownToMdast(markdown))).toBeUndefined();
		expect(gained(htmlToMdast(html), markdownToMdast(markdown.replace('|', '| ' + '<br>'.repeat(9))))).toContain(
			'html:<br>',
		);
	},
);

// The Markdown, and a change to its HTML with the problem it must cause.
test.each<[string, string, string, string]>([
	['a', '<p>', '<p onclick="x">', 'attribute p onclick'],
	['a', '</p>', '<script>x</script></p>', 'element script'],
	['[a](u)', 'href="u"', 'href="javascript:x"', 'links'],
	['[a](u "t\\"x")', 't&quot;x', 't"x', 'attribute a x"'],
	['\\<img src=x onerror=y>', '&lt;', '<', 'attribute img onerror'],
	['a <b>', '&lt;b&gt;', '<b>', 'element b'],
	['[a](javascript:x)', 'a', '<a href="javascript:x">a</a>', 'links'],
	['![a](i)', 'src="i"', 'src="j"', 'images'],
	['![a](i)', 'alt="a"', 'alt="a" onerror="y"', 'attribute img onerror'],
	['```\nx\n```', '<code>', '<code class="language-x">', 'classes'],
	['- [x] a', 'task-list-item', 'x', 'class x'],
	['- [x] a', 'type="checkbox"', 'type="text"', 'input type text'],
	['a[^x]\n\n[^x]: n', '#user-content-fn-x', '/x', 'footnote href'],
	['[a] [^x]\n\n[^x]: n\n\n    [a]: /u', 'href="/u"', 'href="/v"', 'links'],
])('checkEscaping() reports %j with %j changed to %j', (markdown, from, to, problem) => {
	const html = markdownToHtml(markdown);
	const tree = markdownToMdast(markdown);

	expect(checkEscaping(html, tree, false)).toBeUndefined();
	expect(html).toContain(from);
	expect(checkEscaping(html.replace(from, to), tree, false)).toContain(problem);
});

test('checkEscaping() keeps the text after raw HTML with an unclosed comment in an image description', () => {
	const markdown = '![<!X<!--a>b](/u)';

	expect(checkEscaping(markdownToHtml(markdown), markdownToMdast(markdown), false)).toBeUndefined();
});

test('the remark fuzzer accepts the backslash that remark keeps before `|` in raw HTML in a table cell', () => {
	expect(fuzzers.remark.check('| a <!--\\|--> |\n| - |', {})).toBeUndefined();
});

test('repeatsIds() reports a repeated footnote id', () => {
	const html = markdownToHtml('a[^x]\n\n[^x]: n');

	expect(repeatsIds(html)).toBe(false);
	expect(repeatsIds(html.replace('id="footnote-label"', 'id="user-content-fn-x"'))).toBe(true);
});

test.each([
	['<tr>\n<td>a</td>\n<td></td>\n</tr>', '<tr><td>a</td></tr>'],
	['<td align="left">a</td>', '<td>a</td>'],
	['<tr><th>a</th></tr>', '<tr></tr>'],
	['<img src="u" alt="a b" />', '<img src="u" alt="ab">'],
	['<pre><code>\n</code></pre>', '<pre><code></code></pre>'],
	['<p>a <em>b</em></p>', '<p>a<em>b</em></p>'],
	['&amp;lt;', '&lt;'],
	['&lt;b>', '<b>'],
	['<p>a /&gt;</p>', '<p>a&gt;</p>'],
	['<pre><code>a\n  b</code></pre>', '<pre><code>a\nb</code></pre>'],
])('sameSpelling() keeps %j apart from %j', (html, other) => {
	expect(sameSpelling(html)).not.toBe(sameSpelling(other));
});

test('sameSpelling() hides how rehype-stringify writes the same HTML', () => {
	expect(sameSpelling('<p>\n&quot;a&amp;&lt;b&gt;<br />\n</p>\n')).toBe(sameSpelling('<p>"a&#x26;&#x3C;b><br></p>'));
	expect(sameSpelling('<ul>\n</ul>\n /&gt;<img src="a" />')).toBe(sameSpelling('<ul></ul> /><img src="a">'));
});

// Points on the first line, so changed offsets keep matching lines and columns.
const point = (offset: number) => ({ line: 1, column: offset + 1, offset });
const at = (start: number, end: number) => ({ start: point(start), end: point(end) });
const child = (node: MdastNode, ...path: number[]) => path.reduce((parent, i) => parent.children![i], node);

test.each<[string, string, string, (tree: MdastNode) => void]>([
	['an offset out of bounds', 'a', 'bounds', (tree) => Object.assign(tree, { position: at(0, 2) })],
	[
		"a column that doesn't match",
		'a',
		'point',
		(tree) => Object.assign(child(tree, 0).position!.start, { column: 2 }),
	],
	[
		'a child outside its parent',
		'a *b* c',
		'outside',
		(tree) => Object.assign(child(tree, 0, 1, 0), { position: at(0, 1) }),
	],
	[
		'children out of order',
		'a *b* c',
		'order text emphasis',
		(tree) => Object.assign(child(tree, 0, 0), { position: at(5, 7) }),
	],
	['text not in the source', 'a *b* c', 'slice text', (tree) => Object.assign(child(tree, 0, 1, 0), { value: 'x' })],
	['a line ending past the end', '<b>\n', 'slice html', (tree) => Object.assign(child(tree, 0), { value: '<b>\n' })],
	[
		'code lines out of order',
		'```\na\nb\n```',
		'slice code',
		(tree) => Object.assign(child(tree, 0), { value: 'b\na' }),
	],
	[
		'a code line skipped',
		'```\na\nx\nb\n```',
		'slice code',
		(tree) => Object.assign(child(tree, 0), { value: 'a\nb' }),
	],
	[
		'an ATX heading overlapping a definition',
		'[a]: /u\n# h',
		'order definition heading',
		(tree) => Object.assign(child(tree, 1).position!, { start: point(0) }),
	],
])('checkPositions() reports %s', (_, markdown, problem, change) => {
	const tree = markdownToMdast(markdown);

	expect(checkPositions(markdown, tree)).toBeUndefined();
	change(tree);
	expect(checkPositions(markdown, tree)).toContain(problem);
});

test.each([
	['<p onclick="x">a</p>', 'attribute p onclick'],
	['<script>x</script>', 'element script'],
	['<p>a<!-- b --></p>', 'comment'],
	['<a href="java\tscript:x">a</a>', 'url java\tscript:x'],
	['<a href="\u0001 JavaScript:x">a</a>', 'url \u0001 JavaScript:x'],
	['<a href="vbscript:x">a</a>', 'url vbscript:x'],
	['<img src="file:///x">', 'url file:///x'],
	['<img src="data:image/svg+xml,x">', 'url data:image/svg+xml,x'],
	['<a href="data:text/html,x">a</a>', 'url data:text/html,x'],
])('checkSafe() reports %j', (html, problem) => {
	expect(checkSafe(html)).toBe(problem);
});

test('checkSafe() allows safe URLs', () => {
	expect(checkSafe('<a href="/javascript:x">a</a><img src="data:image/png;base64,x" alt="">')).toBeUndefined();
});
