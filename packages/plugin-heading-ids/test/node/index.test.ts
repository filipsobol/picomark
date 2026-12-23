import GithubSlugger, { slug as githubSlug } from 'github-slugger';
import { describe, expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { mathml } from '../../../plugin-math/src/index.ts';
import { createSlugger, headingIds, headingText } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const ICON = '<span class="icon icon-link"></span>';

describe('ids', () => {
	test('adds GitHub-style ids and numbers repeats', () => {
		expect(
			markdownToHtml('# Hello world\n\n## Hello world\n\n### Hello *world*', { plugins: [headingIds()] }),
		).toBe(
			'<h1 id="hello-world">Hello world</h1>\n<h2 id="hello-world-1">Hello world</h2>\n<h3 id="hello-world-2">Hello <em>world</em></h3>\n',
		);
	});

	test('uses inline code but not inline HTML tags or image alt text', () => {
		expect(markdownToHtml('# Use `markdownToHtml` <b>now</b> ![logo](x.png)', { plugins: [headingIds()] })).toBe(
			'<h1 id="use-markdowntohtml-now-">Use <code>markdownToHtml</code> &lt;b&gt;now&lt;/b&gt; <img src="x.png" alt="logo" /></h1>\n',
		);
	});

	test('handles setext headings and headings in containers', () => {
		expect(markdownToHtml('A\n=\n\n> # B', { plugins: [headingIds()] })).toBe(
			'<h1 id="a">A</h1>\n<blockquote>\n<h1 id="b">B</h1>\n</blockquote>\n',
		);
	});

	test('gives headings without a slug the id `section`', () => {
		expect(markdownToHtml('#\n\n# !!!\n\n# Section', { plugins: [headingIds({ autolink: true })] })).toBe(
			`<h1 id="section"></h1>\n<h1 id="section-1"><a href="#section-1" aria-hidden="true" tabindex="-1">${ICON}</a>!!!</h1>\n` +
				`<h1 id="section-2"><a href="#section-2" aria-hidden="true" tabindex="-1">${ICON}</a>Section</h1>\n`,
		);
	});

	test('keeps an id set by another plugin and links to it', () => {
		const customId: Plugin = {
			name: 'custom-id',
			heading(node, ctx) {
				ctx.setAttribute(node, 'id', 'custom');
			},
		};

		const plugin = headingIds({ prefix: 'h-', autolink: { behavior: 'wrap' } });

		expect(markdownToHtml('# A\n\n# A', { plugins: [plugin, customId] })).toBe(
			'<h1 id="custom"><a href="#custom">A</a></h1>\n<h1 id="custom"><a href="#custom">A</a></h1>\n',
		);
	});

	test('adds `prefix` to generated ids and links', () => {
		expect(
			markdownToHtml('# Config\n\n# !!!', {
				plugins: [headingIds({ prefix: 'h-', autolink: { content: '#' } })],
			}),
		).toBe(
			'<h1 id="h-config"><a href="#h-config" aria-hidden="true" tabindex="-1">#</a>Config</h1>\n' +
				'<h1 id="h-section"><a href="#h-section" aria-hidden="true" tabindex="-1">#</a>!!!</h1>\n',
		);
	});

	test('numbers repeats in document order when a plugin replaces a heading container', () => {
		const copyQuotes: Plugin = {
			name: 'copy-quotes',
			blockquote(node, ctx) {
				if (!node.data?.hName) {
					ctx.replace(node, { type: 'blockquote', children: [...node.children], data: { hName: 'aside' } });
				}
			},
		};

		expect(markdownToHtml('# A\n\n> # A\n\n# A', { plugins: [headingIds(), copyQuotes] })).toBe(
			'<h1 id="a">A</h1>\n<aside>\n<h1 id="a-1">A</h1>\n</aside>\n<h1 id="a-2">A</h1>\n',
		);
	});

	test('starts numbering again for each document', () => {
		const plugins = [headingIds()];

		expect(markdownToHtml('# A', { plugins })).toBe('<h1 id="a">A</h1>\n');
		expect(markdownToHtml('# A', { plugins })).toBe('<h1 id="a">A</h1>\n');
	});

	test('handles long and deeply nested headings', () => {
		const long = markdownToHtml(`# ${'*a* '.repeat(100_000)}`, { plugins: [headingIds()] });
		const deep = markdownToHtml(`# ${'*a '.repeat(10_000)}b${' a*'.repeat(10_000)}`, { plugins: [headingIds()] });

		expect(long).toMatch(/^<h1 id="a-a-a/);
		expect(deep).toMatch(/^<h1 id="a-a-a/);
	});
});

describe('autolink', () => {
	test('prepends an icon link by default', () => {
		expect(markdownToHtml('# A *b*', { plugins: [headingIds({ autolink: true })] })).toBe(
			`<h1 id="a-b"><a href="#a-b" aria-hidden="true" tabindex="-1">${ICON}</a>A <em>b</em></h1>\n`,
		);
	});

	test('appends a link with custom content and properties', () => {
		const plugin = headingIds({
			autolink: { behavior: 'append', content: '#', properties: { className: ['anchor'] } },
		});

		expect(markdownToHtml('# A *b*', { plugins: [plugin] })).toBe(
			'<h1 id="a-b">A <em>b</em><a href="#a-b" class="anchor">#</a></h1>\n',
		);
	});

	test('wraps the content', () => {
		expect(markdownToHtml('# A *b*', { plugins: [headingIds({ autolink: { behavior: 'wrap' } })] })).toBe(
			'<h1 id="a-b"><a href="#a-b">A <em>b</em></a></h1>\n',
		);
	});

	test('keeps HTML as content only in a `raw` node', () => {
		const heading = (type: string) =>
			markdownToHtml('# A', {
				plugins: [headingIds({ autolink: { content: { type, value: '<svg></svg>' } } })],
			});

		expect(heading('raw')).toContain('<svg></svg></a>');
		expect(heading('html')).toContain('&lt;svg&gt;&lt;/svg&gt;</a>');
	});

	test('accepts mdast nodes as content', () => {
		const content = [{ type: 'emphasis', children: [{ type: 'text', value: '§' }] }];

		expect(markdownToHtml('# A', { plugins: [headingIds({ autolink: { content } })] })).toBe(
			'<h1 id="a"><a href="#a" aria-hidden="true" tabindex="-1"><em>§</em></a>A</h1>\n',
		);
	});

	test('writes links into Markdown, but not ids', () => {
		expect(markdownToMarkdown('# A', { plugins: [headingIds()] })).toBe('# A\n');
		expect(markdownToMarkdown('# A', { plugins: [headingIds({ autolink: { behavior: 'wrap' } })] })).toBe(
			'# [A](#a)\n',
		);
	});
});

test('headingText leaves out inline HTML and image descriptions', () => {
	let text = '';
	const plugin: Plugin = { name: 'text', heading: (node) => (text = headingText(node)) };

	markdownToHtml('## *A* <b>B</b> ![C](c.png) `D`', { plugins: [plugin] });

	expect(text).toBe('A B  D');
});

test.each([
	['Solve <math><mi>x</mi><mo>+</mo><mi>y</mi></math> fast', 'Solve x+y fast'],
	['<math display="block"><mi>x</mi></math>', 'x'],
	['<math alttext="x > \'0\'"><mi>x</mi><mo>&gt;</mo><mn>0</mn></math>', 'x>0'],
	['<math><mo>&lt;</mo><mo>&amp;</mo><mo>&amp;lt;</mo></math>', '<&&lt;'],
	['<math><mi>x</mi><!-- <mi>y</mi> --></math><!-- z -->', 'x'],
	['<math><mi>x</mi>', 'x'],
	['<math><mi>x</mi><mo><</mo><mi>y</mi></math> end', 'x<y end'],
	['<math><mtext>if x < y then</mtext><mi>z</mi></math> end', 'if x < y thenz end'],
])('headingText reads formulas the same with and without `mathml`: %j', (markdown, expected) => {
	const texts: string[] = [];
	const plugin: Plugin = { name: 'text', heading: (node) => void texts.push(headingText(node)) };

	markdownToHtml(`# ${markdown}`, { plugins: [plugin] });
	markdownToHtml(`# ${markdown}`, { plugins: [plugin], syntax: [mathml()] });

	expect(texts).toEqual([expected, expected]);
});

test.each([
	'<?php echo $a->b ?>',
	'<![CDATA[x>y]]>',
	'<?php echo 1 ?>',
	'<!DOCTYPE x>',
	'<!-- x -->',
	'<b title="x > y">',
])('headingText leaves out %j', (html) => {
	let text;
	const plugin: Plugin = { name: 'text', heading: (node) => void (text = headingText(node)) };

	markdownToHtml(`# A${html}B`, { plugins: [plugin] });

	expect(text).toBe('AB');
});

test.each(['<b>New</b>', '<math><mi>x</mi></math>'])('leaves HTML that a plugin adds out of ids: %j', (value) => {
	const badge: Plugin = { name: 'badge', heading: (node, ctx) => ctx.append(node, { type: 'raw', value }) };

	expect(markdownToHtml('# Usage', { plugins: [badge, headingIds()] })).toBe(`<h1 id="usage">Usage${value}</h1>\n`);
});

describe('createSlugger', () => {
	const INPUTS = [
		'Hello world',
		'  Leading and trailing  ',
		'Multiple   spaces\tand\ttabs',
		'Non breaking space',
		'kebab-case and snake_case',
		'Punctuation: !"#$%&\'()*+,./:;<=>?@[\\]^`{|}~',
		'1.2.3 Release notes',
		'C++ & C#',
		'café, naïve, Ærøskøbing',
		'Straße and İstanbul',
		'ΟΔΟΣ Σίσυφος',
		'Привет, мир',
		'中文标题 日本語の見出し 한국어 제목',
		'مرحبا بالعالم',
		'שלום עולם',
		'हिन्दी शीर्षक',
		'ⒶⒷⒸ ½ x² ①',
		'Ｆｕｌｌｗｉｄｔｈ',
		'Emoji 🎉 👩‍💻 🇨🇿 ❤️',
		'𝒜𝓈𝓉𝓇𝒶𝓁 letters',
		'ZWJ‍and‌ZWNJ',
	];

	test('matches github-slugger', () => {
		const ours = createSlugger();
		const theirs = new GithubSlugger();
		const inputs = [...INPUTS, ...INPUTS, 'hello-world-1', 'Hello world', 'a', 'a-1', 'a', 'a-1', 'a', 'a-2'];

		expect(inputs.map(ours)).toEqual(inputs.map((input) => theirs.slug(input)));
	});

	// github-slugger is generated from Unicode 13 data and removes letters added later, which we keep. It also keeps lone
	// surrogates, which Markdown read from a file can't contain.
	test('keeps every character github-slugger keeps, in the same way', () => {
		const differences = [];

		for (let code = 0; code <= 0x10ffff; code++) {
			const char = String.fromCodePoint(code);
			const expected = githubSlug(char);

			if (expected !== '' && (code < 0xd800 || code > 0xdfff) && createSlugger()(char) !== expected) {
				differences.push(code);
			}
		}

		expect(differences).toEqual([]);
	});
});
