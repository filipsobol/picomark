// Math, directives and CJK emphasis against remark-math, remark-directive and remark-cjk-friendly. Their other tests are in their packages.

import rehypeStringify from 'rehype-stringify';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkCjkFriendlyStrikethrough from 'remark-cjk-friendly-gfm-strikethrough';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { cjk } from '../../plugin-cjk/src/index.ts';
import { directives } from '../../plugin-directives/src/index.ts';
import { math } from '../../plugin-math/src/index.ts';
import { noop, plain } from './helpers.ts';

// All, as they must not get in each other's way.
const syntax = [math(), directives(), cjk()];
const remarkMathParser = unified().use(remarkParse).use(remarkMath);
const remarkMathHtml = unified()
	.use(remarkParse)
	.use(remarkMath)
	.use(remarkRehype, { allowDangerousHtml: true })
	.use(rehypeStringify, { allowDangerousHtml: true, closeSelfClosing: true });
const remarkDirectiveParser = unified().use(remarkParse).use(remarkDirective);
const remarkCjkHtml = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkCjkFriendly)
	.use(remarkCjkFriendlyStrikethrough)
	.use(remarkRehype)
	.use(rehypeStringify);

const MATH_SAMPLES = [
	'a $b$ c',
	'$$a$b$$ $$$ $$ $$$',
	'$$a$ b $$c',
	'$ a $ $  $ $a',
	'\\$a$ b$ $a\\$ b$',
	'`$a`$ b$ $`a$`',
	'*a $b* c$*',
	'$a\nb$ $\nc\n$',
	'[a $b](c) d$ ![x $y$ z](u)',
	'$<b>&amp;$ <i>',
	'p\n$$\na\n$$\nq',
	'$$ a &amp; \\# b\n<x>\n$$',
	'$$a$$\nb',
	'$$\n\n a\n\n$$',
	'  $$\n   a\n b\n  $$',
	'    $$\na',
	'$$$\na\n$$\n$$$$\nb',
	'$$\na',
	'$$\n$$\n\n$$\n\n$$',
	'- $$\n  a\n  $$\n- $b$',
	'> $$\n> a\nb',
	'# a $b$\n\n$a$\n===',
];

const unescapeGreaterThan = (html: string): string => html.trimEnd().replaceAll('&gt;', '>');

test.each(MATH_SAMPLES)('parses and renders like remark-math: %j', (markdown) => {
	const options = { allowDangerousHtml: true, gfm: false, frontmatter: false, syntax };
	// Both escape the same characters, rehype with numeric references.
	const html = String(remarkMathHtml.processSync(markdown))
		.replaceAll('&#x3C;', '&lt;')
		.replaceAll('&#x26;', '&amp;');

	expect(markdownToMdast(markdown, options)).toEqual(plain(remarkMathParser.parse(markdown)));
	expect(unescapeGreaterThan(liteToHtml(markdown, options))).toBe(html);
	expect(unescapeGreaterThan(markdownToHtml(markdown, { ...options, plugins: [noop] }))).toBe(html);
});

test.each([...MATH_SAMPLES, '| $a\\|b$ | $c$ |\n| - | - |'])('writes math that renders the same: %j', (markdown) => {
	const written = markdownToMarkdown(markdown, { syntax });
	// Like code spans, math can trade a line ending for a space.
	const html = (source: string): string => markdownToHtml(source, { syntax }).replaceAll(/(?<!>)\n/g, ' ');

	expect(html(written)).toBe(html(markdown));
	expect(markdownToMarkdown(written, { syntax })).toBe(written);
});

const DIRECTIVE_SAMPLES = [
	'p\n:::b\nr\n:::\ns',
	':::a[b *c*]{.d}\n# e\n\n- f\n- g\n:::\nh',
	'::::a\n:::b\nc\n:::\nd\n::::',
	':::a\n:::b\nc\n:::\nd\n:::',
	':::a\nb\n:::::\nc',
	':::a\nb\n\nc',
	'> :::a\n> b\nc',
	':::a\n> b\nc\n:::',
	':::a\n- b\nc\n:::',
	'- :::a\n  b\n  :::\n- c',
	'  :::a\n   b\n   c\n  :::\n    :::d',
	':::a\n[b]: c\n:::\n[b]',
	':::a[[b] c]\n:::\n:::\n[b]',
	':::a[]\n:::',
	':::a{}\n:::',
	':::a{#b .c .d class="e f" g h=i j=\'k"\' l="&quot;&amp;\\" m=}\n:::',
	':::a{b="c" .d #e f}  \nx\n:::  ',
	':::a{b="c"d}\n:::',
	':::a[b]c\n:::',
	':::a [b]\n:::',
	':::a[b\n:::',
	':::a[\\]]\n:::',
	':::a[`]`]\n:::',
	':::a Title\nb\n:::',
	':::-a\n:::',
	':::a-\n:::',
	':::é-1_b\n:::',
	':::a\0\n:::',
	':::a{\0x=1}\n:::',
	':::a{x="\0" .\0 y=\0}\n:::',
	':::\n:::',
	':::a\n```\n:::\n```\n:::',
	':::a\n<div>\n:::\nb',
	'1. a\n\n   :::b\n\n   c\n\n   :::\n2. d',
];

const withoutPositions = (tree: unknown): unknown =>
	JSON.parse(JSON.stringify(tree, (key, value) => (key === 'position' ? undefined : value)));

test.each(DIRECTIVE_SAMPLES)('parses like remark-directive: %j', (markdown) => {
	const options = { gfm: false, frontmatter: false, syntax };
	const html = liteToHtml(markdown, options);
	const tree = JSON.parse(
		JSON.stringify(markdownToMdast(markdown, options), (key, value) =>
			key === 'data' && value.hName ? undefined : value,
		),
	);

	expect(withoutPositions(tree)).toEqual(withoutPositions(remarkDirectiveParser.parse(markdown)));
	expect(markdownToHtml(markdown, { ...options, plugins: [noop] })).toBe(html);
});

test('gives positions like remark-directive', () => {
	const markdown = '> :::a[g *h*]\n> b\n> :::\n\n  :::f{i}\nj\n:::';

	const positions = (tree: unknown): unknown[] => {
		const found: unknown[] = [];

		JSON.stringify(tree, (_, value) => {
			if (value?.position) {
				found.push([value.type, value.position]);
			}

			return value;
		});

		return found;
	};

	expect(positions(markdownToMdast(markdown, { syntax, position: true }))).toEqual(
		positions(remarkDirectiveParser.parse(markdown)),
	);
});

test.each([
	...DIRECTIVE_SAMPLES,
	'\\:::a\n\n\\:::',
	'- :::a\n  b\n  :::\n  c',
	'- a\n  :::b\n  2. c\n  :::',
	'::::::a\n- ```\n  :::\n  ```\n  :::b\n  > :::::c\n  :::\n::::::',
	'::::a\n```\n   ::: \n\t:::::\n    :::::\n:::::b\n```\n::::',
	'- a\n  :::b\n  :::\n  c',
	'- a\n- > :::b\n  > :::\n  > c',
	':::a[&#32;b&#9;]\n:::',
	':::a[\\\\]\n:::',
	':::a[[`[`] `]`](u)]\n:::',
	':::a[<b title="]">x</b> `[`]]\n:::',
	':::a[www.b.c]\n:::',
])('writes directives that read back the same: %j', (markdown) => {
	const written = markdownToMarkdown(markdown, { syntax });

	// Comments pair brackets in labels.
	expect(liteToHtml(written, { syntax }).replaceAll(/<!--[[\]]+-->/g, '')).toBe(liteToHtml(markdown, { syntax }));
	expect(markdownToMarkdown(written, { syntax })).toBe(written);
});

const CJK_SAMPLES = [
	'**この文は重要です。**次',
	'これは**「重要」**です',
	'这是*“重点”。*后面',
	'**이 텍스트(문장)**는',
	'~~「取り消し」~~です ~「一」~です ~~~「三」~~~です',
	'これは_「重要」_です __「重要」__です',
	'a**(b)**c **(漢)**c',
	'**「a」 **b ** 「a」**b',
	'\u3000**「a」**\u3000b',
	'**「a」**',
	'漢*「a**「b」**c」*漢',
	'漢**「a」***b*',
	'\u{20BB7}**(a)**\u{20BB7}',
	'a**\u{20BB7}(a)**b',
	'葛\u{E0100}**(a)**b',
	'a**。\uFE00**b',
	'\u201D\uFE01**(a)** \u201D**(a)**',
	'**「a」**\uFEFFb',
	'😀**(a)**b ㊙\uFE0F**(a)**b',
	'한국어**(a)**b',
	'\\**「a」**b 漢\\***「a」**b',
	'| 漢**「a」**漢 |\n| - |',
];

test.each(CJK_SAMPLES)('renders emphasis like remark-cjk-friendly: %j', (markdown) => {
	const html = liteToHtml(markdown, { syntax });
	const written = markdownToMarkdown(markdown, { syntax });

	expect(html.trimEnd()).toBe(String(remarkCjkHtml.processSync(markdown)));
	expect(markdownToHtml(markdown, { syntax, plugins: [noop] })).toBe(html);
	expect(markdownToHtml(written, { syntax })).toBe(html);
});
