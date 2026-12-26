import { describe, expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';
import { mathml } from '../../../plugin-math/src/index.ts';
import { toc } from '../../src/index.ts';
import type { TocEntry, TocOptions } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

function markdown(input: string, options?: TocOptions, plugins: Plugin[] = []): string {
	return markdownToMarkdown(input, { plugins: [toc(options), ...plugins] });
}

function entries(input: string, options?: TocOptions, before: Plugin[] = [], after: Plugin[] = []): TocEntry[] {
	let result: TocEntry[] = [];

	markdownToHtml(input, {
		plugins: [...before, toc({ ...options, onEntries: (list) => (result = list) }), ...after],
	});

	return result;
}

describe('insert', () => {
	test('adds links to the headings after the comment', () => {
		expect(
			markdownToHtml('# Intro\n\n<!-- toc -->\n\n## Usage\n\n### Options\n\n## API', {
				plugins: [toc()],
			}),
		).toBe(
			'<h1 id="intro">Intro</h1>\n<ul>\n<li><a href="#usage">Usage</a>\n<ul>\n<li><a href="#options">Options</a></li>\n</ul>\n</li>\n<li><a href="#api">API</a></li>\n</ul>\n' +
				'<h2 id="usage">Usage</h2>\n<h3 id="options">Options</h3>\n<h2 id="api">API</h2>\n',
		);
	});

	test.each([
		['the comment', '<!-- toc -->', {}],
		['a heading', '# Contents', { heading: 'contents' }],
	])('links deeply nested headings after %s', (_, start, options) => {
		const text = `${'*a '.repeat(10_000)}[b](c)[^1]${' a*'.repeat(10_000)}`;
		const output = markdown(`${start}\n\n# ${text}\n\n[^1]: d`, options);

		// Markdown can't nest emphasis directly in emphasis, so the output has only the outer one.
		expect(output).toMatch(/\n\* \[\*(a ){10000}b( a){10000}\*\]\(#a-/);
	});

	test('finds a comment that another plugin inserted', () => {
		const comment: Plugin = {
			name: 'comment',
			before: (root, ctx) => ctx.prepend(root, { type: 'raw', value: '<!-- toc -->' }),
		};

		expect(markdownToHtml('# A', { plugins: [comment, toc()] })).toBe(
			'<!-- toc -->\n<ul>\n<li><a href="#a">A</a></li>\n</ul>\n<h1 id="a">A</h1>\n',
		);
	});

	test('writes the list as Markdown that parses back the same', () => {
		const output = markdown('<!-- toc -->\n\n## A\n\n### B\n\n## C');

		expect(output).toBe('<!-- toc -->\n\n* [A](#a)\n  * [B](#b)\n* [C](#c)\n\n## A\n\n### B\n\n## C\n');
		expect(markdownToMarkdown(output)).toBe(output);
	});

	test('adds the list under a heading only with `heading`', () => {
		const input = '## Contents\n\n## A\n';

		expect(markdown(input)).toBe(input);
		expect(markdown(input, { heading: 'contents|toc' })).toBe('## Contents\n\n* [A](#a)\n\n## A\n');
	});

	test('matches `heading` with the whole text', () => {
		const input = '## Contents of the box\n\n## A\n';

		expect(markdown(input, { heading: 'contents|toc' })).toBe(input);
	});

	test('keeps the rest of the section, without linking its subheadings', () => {
		expect(markdown('## Contents\n\nText\n\n* Item\n\n### Sub\n\n## A', { heading: 'contents' })).toBe(
			'## Contents\n\n* [A](#a)\n\nText\n\n* Item\n\n### Sub\n\n## A\n',
		);
	});

	test.each(['## Contents', '<!-- toc -->'])('replaces only the list directly after %s', (spot) => {
		expect(markdown(`${spot}\n\n1. old\n\n* Other\n\nText\n\n## A`, { heading: 'contents' })).toBe(
			`${spot}\n\n* [A](#a)\n\n- Other\n\nText\n\n## A\n`,
		);
	});

	test.each(['## Contents', '<!-- toc -->'])('updates the list after %s when it runs again', (spot) => {
		const options = { heading: 'contents' };
		const output = markdown(`${spot}\n\n* Other\n\nText\n\n## A\n\n#### B`, options);

		expect(markdown(output, options)).toBe(output);
		expect(markdown(`${output}\n## C`, options)).toBe(
			`${spot}\n\n* [A](#a)\n  * * [B](#b)\n* [C](#c)\n\nText\n\n## A\n\n#### B\n\n## C\n`,
		);
	});

	test('puts the list after the comment instead of under a matching heading', () => {
		expect(
			markdown('# Title\n\n## Contents\n\nText\n\n<!-- toc -->\n\n## A\n\n<!-- toc -->', { heading: 'contents' }),
		).toBe('# Title\n\n## Contents\n\nText\n\n<!-- toc -->\n\n* [A](#a)\n\n## A\n\n<!-- toc -->\n');
	});

	test.each(['<!--toc-->', '<!-- TOC -->', '  <!--\n\ttoc  -->  '])('accepts %j as the comment', (comment) => {
		expect(markdown(`${comment}\n\n## A`)).toContain('\n\n* [A](#a)\n\n## A\n');
	});

	test.each([
		'> <!-- toc -->',
		'* <!-- toc -->',
		'Text <!-- toc -->',
		'<!-- toc --> text',
		'<!-- a --><!-- toc -->',
		'```\n<!-- toc -->\n```',
	])('ignores the comment in %j', (input) => {
		expect(markdown(`${input}\n\n## A`)).toBe(`${input}\n\n## A\n`);
	});

	test('ignores a matching heading in a block quote', () => {
		const input = '* keep\n\n> ## Contents\n\n## A\n';

		expect(markdown(input, { heading: 'contents' })).toBe(input);
	});

	test('links every heading after the comment, whatever its rank', () => {
		expect(markdown('## Title\n\n<!-- toc -->\n\n### Sub\n\n## A')).toBe(
			'## Title\n\n<!-- toc -->\n\n* * [Sub](#sub)\n* [A](#a)\n\n### Sub\n\n## A\n',
		);
	});

	test('uses only the first matching heading', () => {
		expect(markdown('## Contents\n\n## A\n\n## Contents', { heading: 'contents' })).toBe(
			'## Contents\n\n* [A](#a)\n* [Contents](#contents-1)\n\n## A\n\n## Contents\n',
		);
	});

	test('leaves the document unchanged without headings to link', () => {
		const input = '## A\n\n<!-- toc -->\n\n* old';

		expect(markdownToHtml(input, { plugins: [toc()] })).toBe(markdownToHtml(input));
	});

	test('leaves the document unchanged without a place for a list', () => {
		expect(markdownToHtml('## A\n\n## B', { plugins: [toc()] })).toBe('<h2>A</h2>\n<h2>B</h2>\n');
	});

	test('nests a skipped rank in an item without a link', () => {
		expect(markdown('<!-- toc -->\n\n## A\n\n#### B')).toBe(
			'<!-- toc -->\n\n* [A](#a)\n  * * [B](#b)\n\n## A\n\n#### B\n',
		);
	});

	test('keeps formatting, but not links and footnote references', () => {
		expect(markdown('<!-- toc -->\n\n## *A* `b` [c](u)[^1]\n\n[^1]: Note')).toBe(
			'<!-- toc -->\n\n* [*A* `b` c](#a-b-c)\n\n## *A* `b` [c](u)[^1]\n\n[^1]: Note\n',
		);
		expect(
			markdownToHtml('<!-- toc -->\n\n## *[a](https://b) c*\n\n## *a[^1]*\n\n[^1]: Note', { plugins: [toc()] }),
		).toContain('<a href="#a-c"><em>a c</em></a></li>\n<li><a href="#a"><em>a</em></a>');
	});

	test('`maxDepth` leaves out deeper headings', () => {
		expect(markdown('<!-- toc -->\n\n## A\n\n### B', { maxDepth: 2 })).toBe(
			'<!-- toc -->\n\n* [A](#a)\n\n## A\n\n### B\n',
		);
	});

	test('`skip` leaves out matching headings', () => {
		expect(markdown('<!-- toc -->\n\n## A\n\n## Changelog', { skip: 'changelog|license' })).toBe(
			'<!-- toc -->\n\n* [A](#a)\n\n## A\n\n## Changelog\n',
		);
	});

	test('`ordered` makes ordered lists', () => {
		expect(markdown('<!-- toc -->\n\n## A\n\n### B', { ordered: true })).toBe(
			'<!-- toc -->\n\n1. [A](#a)\n   1. [B](#b)\n\n## A\n\n### B\n',
		);
	});

	test('`tight: false` spreads items with nested lists', () => {
		expect(markdown('<!-- toc -->\n\n## A\n\n### B\n\n## C', { tight: false })).toBe(
			'<!-- toc -->\n\n* [A](#a)\n\n  * [B](#b)\n\n* [C](#c)\n\n## A\n\n### B\n\n## C\n',
		);
	});
});

describe('entries', () => {
	test('passes the depth, text and id of each heading', () => {
		expect(entries('# Title\n\n## Hello *world*\n\n### Sub')).toEqual([
			{ depth: 1, text: 'Title', id: 'title' },
			{ depth: 2, text: 'Hello world', id: 'hello-world' },
			{ depth: 3, text: 'Sub', id: 'sub' },
		]);
	});

	test('sets the ids on the headings', () => {
		expect(markdownToHtml('## A', { plugins: [toc({ onEntries: () => {} })] })).toBe('<h2 id="a">A</h2>\n');
	});

	test.each(['## Contents', '<!-- toc -->'])('passes the entries of the list after %s', (spot) => {
		expect(entries(`## A\n\n${spot}\n\n## B`, { heading: 'contents' })).toEqual([{ depth: 2, text: 'B', id: 'b' }]);
	});

	test('numbers repeated headings', () => {
		expect(entries('## Hello world\n\n## Hello world').map(({ id }) => id)).toEqual([
			'hello-world',
			'hello-world-1',
		]);
	});

	test('leaves out headings in containers and empty headings', () => {
		expect(entries('> ## A\n\n- ## B\n\n##\n\n## C')).toEqual([{ depth: 2, text: 'C', id: 'c' }]);
	});

	test('leaves out inline HTML from the text', () => {
		expect(entries('## A <kbd>B</kbd> *<kbd>C</kbd>*')).toEqual([{ depth: 2, text: 'A B C', id: 'a-b-c' }]);
	});

	test('keeps formulas from `mathml`', () => {
		const formula = '<math><mi>x</mi><mo>+</mo><mi>y</mi></math>';
		const options = { allowDangerousHtml: true, syntax: [mathml()], plugins: [toc()] };

		expect(markdownToHtml(`<!-- toc -->\n\n# ${formula}`, options)).toBe(
			`<!-- toc -->\n<ul>\n<li><a href="#xy">${formula}</a></li>\n</ul>\n<h1 id="xy">${formula}</h1>\n`,
		);
	});

	test('are the same without positions in the result', () => {
		const input = '# Solve <math><mi>x</mi></math>\n\n# <math><mi>y</mi></math>';

		const read = (position: boolean) => {
			let result: TocEntry[] = [];

			const plugins = [headingIds(), toc({ onEntries: (list) => (result = list) })];
			const tree = markdownToMdast(input, { plugins, position, syntax: [mathml()] });

			return [result, tree.children.map((node) => node.data)];
		};

		expect(read(false)).toEqual([
			[
				{ depth: 1, text: 'Solve x', id: 'solve-x' },
				{ depth: 1, text: 'y', id: 'y' },
			],
			[{ hProperties: { id: 'solve-x' } }, { hProperties: { id: 'y' } }],
		]);
		expect(read(true)).toEqual(read(false));
	});

	test('leaves out image descriptions from the text', () => {
		expect(entries('## ![Logo](logo.png) Name')).toEqual([{ depth: 2, text: ' Name', id: '-name' }]);
	});

	test('links headings without a slug to `section`, counting empty headings', () => {
		expect(markdownToHtml('<!-- toc -->\n\n##\n\n## !!!', { plugins: [toc()] })).toBe(
			'<ul>\n<li><a href="#section-1">!!!</a></li>\n</ul>\n<h2 id="section"></h2>\n<h2 id="section-1">!!!</h2>\n',
		);
	});

	test('skips headings that a later plugin removes', () => {
		const removeTitle: Plugin = {
			name: 'remove-title',
			heading: (node, ctx) => node.depth === 1 && ctx.remove(node),
		};

		expect(entries('# Title\n\n## A', {}, [], [removeTitle])).toEqual([{ depth: 2, text: 'A', id: 'a' }]);
	});

	test('adds `prefix` to generated ids', () => {
		expect(markdownToHtml('<!-- toc -->\n\n## A', { plugins: [toc({ prefix: 'h-' })] })).toBe(
			'<ul>\n<li><a href="#h-a">A</a></li>\n</ul>\n<h2 id="h-a">A</h2>\n',
		);
	});

	test('starts again for each document', () => {
		const ids: string[] = [];
		const plugin = toc({ onEntries: (list) => ids.push(...list.map(({ id }) => id)) });

		markdownToHtml('## A', { plugins: [plugin] });
		markdownToHtml('## A', { plugins: [plugin] });

		expect(ids).toEqual(['a', 'a']);
	});
});

describe('with headingIds', () => {
	const input = '<!-- toc -->\n\n## A\n\n## A';

	test.each([
		['before', [headingIds(), toc()]],
		['after', [toc(), headingIds()]],
	])('links to its ids when registered %s', (_, plugins) => {
		expect(markdownToHtml(input, { plugins })).toBe(
			'<ul>\n<li><a href="#a">A</a></li>\n<li><a href="#a-1">A</a></li>\n</ul>\n' +
				'<h2 id="a">A</h2>\n<h2 id="a-1">A</h2>\n',
		);
	});

	test.each([
		['before', [headingIds({ prefix: 'h-' }), toc({ prefix: 'h-' })]],
		['after', [toc({ prefix: 'h-' }), headingIds({ prefix: 'h-' })]],
	])('gives unlinked headings the same ids when registered %s', (_, plugins) => {
		expect(markdownToHtml('## A\n\n<!-- toc -->\n\n## A\n\n> ## A\n\n## A', { plugins })).toBe(
			'<h2 id="h-a">A</h2>\n<ul>\n<li><a href="#h-a-1">A</a></li>\n<li><a href="#h-a-3">A</a></li>\n</ul>\n' +
				'<h2 id="h-a-1">A</h2>\n<blockquote>\n<h2 id="h-a-2">A</h2>\n</blockquote>\n<h2 id="h-a-3">A</h2>\n',
		);
	});

	test.each([
		['before', [headingIds({ autolink: true }), toc()]],
		['after', [toc(), headingIds({ autolink: true })]],
	])('leaves out its autolinks when registered %s', (_, plugins) => {
		expect(markdownToMarkdown(input, { plugins })).toContain('<!-- toc -->\n\n* [A](#a)\n* [A](#a-1)\n\n');
	});

	test('unwraps links in the links that wrap headings', () => {
		const plugins = [headingIds({ autolink: { behavior: 'wrap' } }), toc()];

		expect(markdownToHtml('<!-- toc -->\n\n# See *[docs](/d)*', { plugins })).toContain(
			'<li><a href="#see-docs">See <em>docs</em></a></li>',
		);
	});

	test.each([
		['before', [headingIds(), toc()]],
		['after', [toc(), headingIds()]],
	])('links headings without a slug to its ids when registered %s', (_, plugins) => {
		expect(markdownToHtml('<!-- toc -->\n\n##\n\n## !!!', { plugins })).toBe(
			'<ul>\n<li><a href="#section-1">!!!</a></li>\n</ul>\n<h2 id="section"></h2>\n<h2 id="section-1">!!!</h2>\n',
		);
	});

	test('reuses ids from other plugins', () => {
		const custom: Plugin = { name: 'custom', heading: (node, ctx) => ctx.setAttribute(node, 'id', 'custom') };

		expect(entries('## A', {}, [custom])).toEqual([{ depth: 2, text: 'A', id: 'custom' }]);
	});
});
