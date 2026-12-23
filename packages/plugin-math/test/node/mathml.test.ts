import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { pick, rng } from '../../../tests/fuzz/fuzz.ts';
import { math, mathml } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const syntax = [mathml()];
const visitNothing: Plugin = { name: 'nothing', text() {} };
const FORMULA = '<math><mo>*</mo><mi>a_1</mi><mo>*</mo></math>';

// The HTML with raw HTML kept, which must be the same without a tree and with one.
const render = (markdown: string): string => {
	const options = { allowDangerousHtml: true, syntax };
	const html = markdownToHtml(markdown, options);

	expect(liteToHtml(markdown, options)).toBe(html);
	expect(markdownToHtml(markdown, { ...options, plugins: [visitNothing] })).toBe(html);

	return html;
};

const IN_TEXT = [
	[`*a* ${FORMULA} *b*`, `<p><em>a</em> ${FORMULA} <em>b</em></p>\n`],
	[`*a ${FORMULA} b*`, `<p><em>a ${FORMULA} b</em></p>\n`],
	[
		'<math><annotation>[a](b) `c` \\{ &amp; www.d.e</annotation></math>',
		'<p><math><annotation>[a](b) `c` \\{ &amp; www.d.e</annotation></math></p>\n',
	],
	['<MATH display="block">*a*</Math > *b*', '<p><MATH display="block">*a*</Math > <em>b</em></p>\n'],
	['a <math>\n*b*\n</math> *c*', '<p>a <math>\n*b*\n</math> <em>c</em></p>\n'],
	[`# ${FORMULA}`, `<h1>${FORMULA}</h1>\n`],
	[`- a\n- ${FORMULA}`, `<ul>\n<li>a</li>\n<li>${FORMULA}</li>\n</ul>\n`],
	['> a <math>\n> *b*</math>', '<blockquote>\n<p>a <math>\n*b*</math></p>\n</blockquote>\n'],
	[
		`| a |\n| - |\n| ${FORMULA} |\n| <math>*b\\|c*</math> |`,
		`<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>${FORMULA}</td>\n</tr>\n` +
			'<tr>\n<td><math>*b|c*</math></td>\n</tr>\n</tbody>\n</table>\n',
	],
];

test.each(IN_TEXT)('leaves formulas in text alone: %j', (markdown, expected) => {
	expect(render(markdown)).toBe(expected);
});

test.each([
	['`<math>` *a*', '<p><code>&lt;math&gt;</code> <em>a</em></p>\n'],
	['```\n<math>\n```\n*a*', '<pre><code>&lt;math&gt;\n</code></pre>\n<p><em>a</em></p>\n'],
	['\\<math> *a*', '<p>&lt;math&gt; <em>a</em></p>\n'],
	['a <!-- <math> --> *b*', '<p>a <!-- <math> --> <em>b</em></p>\n'],
	['a <math/> *b* <math display="block" /> *c*', '<p>a <math/> <em>b</em> <math display="block" /> <em>c</em></p>\n'],
	['a <math-field>*b*</math-field>', '<p>a <math-field><em>b</em></math-field></p>\n'],
])('parses text without a formula as usual: %j', (markdown, expected) => {
	expect(render(markdown)).toBe(expected);
});

test('an unfinished formula takes the rest of its paragraph', () => {
	expect(render('*a* <math><mo>*</mo><mo>*</mo>\n*b*\n\n*c*')).toBe(
		'<p><em>a</em> <math><mo>*</mo><mo>*</mo>\n*b*</p>\n<p><em>c</em></p>\n',
	);
});

const IN_HTML = [
	'<table>\n<tr><td><math>\n<mo>*</mo>\n\n<mo>*</mo>\n\n\n    a\n</math></td></tr>\n</table>\n',
	'<div>\n<math>\n\n*a*\n</math>\n<math display="block">\n\n*b*\n</math>\n</div>\n',
	'<math>\n\n- a\n\n</math>\n',
	'<div>\n<math alttext="a < b">\n\n*a*</math\n>\n</div>\n',
];

test.each(IN_HTML)('a blank line in a formula does not end an HTML block: %j', (html) => {
	const [first, ...lines] = html.trimEnd().split('\n');
	const item = [`- ${first}`, ...lines.map((line) => line && '  ' + line)].join('\n');

	expect(render(`${html}\n*a*`)).toBe(`${html}<p><em>a</em></p>\n`);
	expect(render(`${item}\n- a`)).toBe(`<ul>\n<li>\n${html}</li>\n<li>a</li>\n</ul>\n`);
	expect(render(`${html.replaceAll(/^/gm, '> ')}\na`)).toBe(`<blockquote>\n${html}</blockquote>\n<p>a</p>\n`);
});

test.each([
	'<div>The <math> element</div>\n',
	'<div>\n<!-- <math> -->\n</div>\n',
	'<div>\n<math/>\n</div>\n',
	'<table>\n<tr><td><math>\n<mo>*</mo>\n',
])('a blank line still ends an HTML block without a whole formula: %j', (html) => {
	expect(render(`${html}\n*a* ${FORMULA}`)).toBe(`${html}<p><em>a</em> ${FORMULA}</p>\n`);
});

test('a blank line outside of a formula ends an HTML block', () => {
	expect(render('a <math>\n\n<div>\n\n*a* </math>')).toBe('<p>a <math></p>\n<div>\n<p><em>a</em> </math></p>\n');
	expect(render('<div>\n<math/>\n\n*a*\n</math>')).toBe('<div>\n<math/>\n<p><em>a</em>\n</math></p>\n');
	expect(render('<div>\n<math-field>\n\n*x*\n\n</math-field>')).toBe(
		'<div>\n<math-field>\n<p><em>x</em></p>\n</math-field>\n',
	);
	expect(render('<div>\n<math><mi>x</mi></math>\n\n*a* </math>')).toBe(
		'<div>\n<math><mi>x</mi></math>\n<p><em>a</em> </math></p>\n',
	);
	expect(render('<div>\n<math>\n\n</math>\n\n*a*\n\n</div>')).toBe(
		'<div>\n<math>\n\n</math>\n<p><em>a</em></p>\n</div>\n',
	);
});

test('formulas show as text by default', () => {
	const text = '&lt;math&gt;&lt;mo&gt;*&lt;/mo&gt;&lt;mi&gt;a_1&lt;/mi&gt;&lt;mo&gt;*&lt;/mo&gt;&lt;/math&gt;';

	expect(markdownToHtml(`${FORMULA} *b*`, { syntax })).toBe(`<p>${text} <em>b</em></p>\n`);
	expect(markdownToHtml('<div>\n<math>\n\n*a*</math>\n</div>', { syntax })).toBe(
		'<p>&lt;div&gt;\n&lt;math&gt;\n\n*a*&lt;/math&gt;\n&lt;/div&gt;</p>\n',
	);
});

test('`tagFilter` also filters tags in formulas', () => {
	const options = { allowDangerousHtml: true, tagFilter: true, syntax };

	expect(markdownToHtml('<math><script>x</script></math>', options)).toBe(
		'<p><math>&lt;script>x&lt;/script></math></p>\n',
	);
});

test('formulas are single nodes in trees', () => {
	const paragraph = (type: string): object => ({
		children: [
			{ type: 'text', value: 'a ' },
			{ type, value: FORMULA },
		],
	});

	expect(markdownToMdast(`a ${FORMULA}`, { syntax }).children).toMatchObject([
		{
			children: [
				{ type: 'text' },
				{
					type: 'html',
					value: FORMULA,
					position: { start: { offset: 2 }, end: { offset: 2 + FORMULA.length } },
				},
			],
		},
	]);
	expect(markdownToHast(`a ${FORMULA}`, { syntax, allowDangerousHtml: true }).children).toMatchObject([
		paragraph('raw'),
	]);
	expect(markdownToHast(`a ${FORMULA}`, { syntax }).children).toMatchObject([paragraph('text')]);
});

test.each([
	...IN_TEXT.map(([markdown]) => markdown),
	...IN_HTML,
	'- <math>\n\n  </math>\n- a',
	'- <div>\n  <math>\n  </div>\n\n  </math>\n  </div>\n- a',
	'- <div>\n  <math\n  display="block">\n  </div>\n- a',
	// The writer drops the last line, whose `>` could end the tag.
	'> <div>\n> <math>\n>\n> *a*\n> </math\n>\n',
	// Written as `\</math>`, which must not end the formula above it.
	'<div>The <math> element</div>\n\n*a* &lt;/math>',
])('writes Markdown that reads back the same: %j', (markdown) => {
	const written = markdownToMarkdown(markdown, { syntax });

	expect(render(written)).toBe(render(markdown));
	expect(markdownToMarkdown(written, { syntax })).toBe(written);
});

test('a formula cut off after a backslash keeps its table cell', () => {
	const options = { syntax, tableCellPadding: false, tablePipeAlign: false };
	const written = markdownToMarkdown('| a | b |\n| - | - |\n| <math>\\ | *c* |', options);

	expect(written).toBe('|a|b|\n|-|-|\n|<math>\\ |*c*|\n');
	expect(markdownToMarkdown(written, options)).toBe(written);
});

// The blank line ends the HTML, so `x` is a paragraph, which `b` on the next line would continue.
test.each(['<div>\n<math>\n\nx', '<div>\n\nx</math>'])('text stays out of HTML from a plugin: %j', (value) => {
	const plugin: Plugin = {
		name: 'replace',
		blockquote: (node, ctx) => ctx.replace(node.children[0], { type: 'html', value }),
	};
	const quote = value.replaceAll(/\n(.?)/g, (_, next) => `\n  >${next && ' '}${next}`);

	expect(markdownToMarkdown('- > a\n  >\n  b', { syntax, plugins: [plugin] })).toBe(`* > ${quote}\n  >\n  b\n`);
});

test('works together with `math`', () => {
	const options = { allowDangerousHtml: true };
	const markdown = `$a$ <math>$b$</math> $<math>$ *c*`;
	const html =
		'<p><code class="language-math math-inline">a</code> <math>$b$</math> ' +
		'<code class="language-math math-inline">&lt;math&gt;</code> <em>c</em></p>\n';

	expect(markdownToHtml(markdown, { ...options, syntax: [math(), mathml()] })).toBe(html);
	expect(markdownToHtml(markdown, { ...options, syntax: [mathml(), math()] })).toBe(html);
});

test('formulas render like a word in their place', () => {
	const random = rng(1);
	const blocks = ['\n', '\n\n', '\n- ', '\n\n> ', '\n\n1. ', '\n\n## ', '\n\n| a | b |\n| - | - |\n| ', ' | '];
	const inlines = ['x', ' ', '. ', '**b** ', '`c` ', '[d](e) '];
	const content = ['<mo>*</mo>', '<mo>_</mo>', '<mo>~</mo>', '`', '[a](b)', '\\{ \\\\ a_1', '<mi>x</mi>'];

	for (let i = 0; i < 1000; i++) {
		const formulas: string[] = [];
		const markdown = Array.from({ length: 10 }, () => {
			if (random() < 0.6) {
				return pick(random, random() < 0.5 ? blocks : inlines);
			}

			formulas.push(`<math>${pick(random, content)}${pick(random, content)}</math>`);

			return ` FORMULA${formulas.length - 1}. `;
		}).join('');
		const withFormulas = (text: string): string => text.replaceAll(/FORMULA(\d+)/g, (_, n) => formulas[n]);

		expect(render(withFormulas(markdown))).toBe(withFormulas(render(markdown)));
	}
});
