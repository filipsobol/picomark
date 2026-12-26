import { execFileSync } from 'node:child_process';
import { expect, test, vi } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import { Budget, ELEMENT_COST } from '../../core/src/common/budget.ts';
import { TEXT, Tree } from '../../core/src/tree/arena.ts';
import { cjk } from '../../plugin-cjk/src/index.ts';
import { directives } from '../../plugin-directives/src/index.ts';
import { headingIds } from '../../plugin-heading-ids/src/index.ts';
import { math, mathml } from '../../plugin-math/src/index.ts';
import { toc } from '../../plugin-toc/src/index.ts';
import { noop } from './helpers.ts';
import type { Context, HastNode, HastRoot, NodeView, Plugin } from '@picomark/node';

// Inputs in the style of cmark's pathological_tests.py. Each input grows linearly with `n`, so linear parsing takes
// about 4 times as long for 4n as for n, and quadratic parsing about 16 times. Comparing the two instead of checking
// an absolute time keeps the test independent of the machine. The sizes keep the inputs small enough that garbage
// collection doesn't skew the ratio, and large enough that the quadratic cases this guards against show it.
const MAX_RATIO = 12;
// The tree path builds and walks a tree first, which takes about 3.5 times as long as rendering directly.
const MAX_TREE_RATIO = 15;
const RUNS = 5;
// Small inputs render several times per run, so that timer resolution and short pauses don't decide the ratio.
const MIN_RUN_MS = 2;

const CASES: [name: string, n: number, make: (n: number) => string][] = [
	// Blocks
	['nested quotes on one line', 5000, (n) => '>'.repeat(n) + ' a'],
	['nested ordered lists on one line', 2500, (n) => '1. '.repeat(n)],
	['nested bullet lists on one line', 2500, (n) => '- '.repeat(n) + 'a'],
	['nested footnotes on one line', 2500, (n) => '[^a]: '.repeat(n) + 'x'],
	['blank lines in a fence in nested lists', 1250, (n) => '- '.repeat(n) + '```\n' + '\n'.repeat(n)],
	['whitespace lines in a fence in nested lists', 1250, (n) => '- '.repeat(n) + '```\n' + ' \n'.repeat(n)],
	['blank lines in indented code in nested lists', 1250, (n) => '- '.repeat(n) + '    x\n' + '\n'.repeat(n)],
	['blank lines in raw HTML in nested lists', 1250, (n) => '- '.repeat(n) + '<!--\n' + '\n'.repeat(n)],
	['lines that could close a fence', 5000, (n) => '````\n' + '```\na ```\n'.repeat(n)],
	[
		'long fences that are one short of closing',
		5000,
		(n) => '`'.repeat(n) + '\n' + ('`'.repeat(n - 1) + '\n').repeat(3),
	],
	['a comment in a quote', 5000, (n) => '> <!--\n' + '> some text in a comment\n'.repeat(n)],
	['raw HTML with closing tags and CRs', 20000, (n) => '<pre>\r' + '</a\r'.repeat(n)],
	['blank lines in nested footnotes', 1250, (n) => '[^a]: '.repeat(n) + 'x\n' + '\n'.repeat(n)],
	['quote markers around nested lists', 1250, (n) => '> ' + '- '.repeat(n) + 'a\n' + '>\n'.repeat(n)],
	['lazy lines in nested lists', 1250, (n) => '- '.repeat(n) + 'a\n' + 'b\n'.repeat(n)],
	['lazy lines in nested quotes', 1250, (n) => '> '.repeat(n) + 'a\n' + 'b\n'.repeat(n)],
	['item content after a blank line in nested lists', 5000, (n) => '- '.repeat(n) + 'a\n\n' + '  '.repeat(n) + 'b\n'],
	['empty list items', 5000, (n) => '- \n\n'.repeat(n)],
	['lines in an unclosed definition label', 5000, (n) => '[' + 'a\n'.repeat(n)],
	['lines in an unclosed definition title', 5000, (n) => '[a]: /u "' + 'x\n'.repeat(n)],
	['multi-line definition labels', 5000, (n) => '[a\nb]: /u\n'.repeat(n)],
	[
		'many definitions and references',
		2500,
		(n) => Array.from({ length: n }, (_, i) => `[l${i}]: /u\n`).join('') + '[l0] '.repeat(n),
	],
	['paragraph lines after an indented one', 5000, (n) => 'a\n b\n' + 'c\n'.repeat(n)],
	['setext underline after a long paragraph', 5000, (n) => 'a\n'.repeat(n) + '='],
	['table rows', 2500, (n) => 'a | b\n| - |\n'.repeat(n)],
	['wide table header', 2500, (n) => '|'.repeat(n) + '\n' + '|-'.repeat(n)],
	// Inlines
	['nested strong and emphasis', 1250, (n) => '*a **a '.repeat(n) + 'b' + ' a** a*'.repeat(n)],
	['emphasis closers without openers', 5000, (n) => 'a_ '.repeat(n)],
	['emphasis openers without closers', 5000, (n) => '_a '.repeat(n)],
	['mismatched emphasis', 5000, (n) => '*a_ '.repeat(n)],
	['emphasis runs that are multiples of 3', 5000, (n) => 'a**b' + 'c* '.repeat(n)],
	['link closers without openers', 5000, (n) => 'a]'.repeat(n)],
	['link openers without closers', 5000, (n) => '[a'.repeat(n)],
	['link openers and emphasis closers', 5000, (n) => '[ a_'.repeat(n)],
	['nested brackets', 5000, (n) => '['.repeat(n) + 'a' + ']'.repeat(n)],
	['unclosed link destinations', 5000, (n) => '[a](<b'.repeat(n) + ' [a](b'.repeat(n)],
	['unclosed link destinations before a reference', 20000, (n) => '[](<'.repeat(n) + '&amp;'],
	['unclosed nested link destinations before a reference', 20000, (n) => '[](b('.repeat(n) + '&amp;'],
	['reference openers after a reference', 5000, (n) => '[a]: /u\n\n' + '[a]['.repeat(n)],
	['unclosed HTML comments', 5000, (n) => '</' + '<!--'.repeat(n)],
	['unclosed processing instructions', 5000, (n) => 'a ' + '<?x'.repeat(n)],
	['NUL characters', 5000, (n) => 'abc\0de\0'.repeat(n)],
	['footnote reference openers', 5000, (n) => '[^'.repeat(n) + '\n\n[^a]: x'],
	['strikethrough', 5000, (n) => '~'.repeat(n) + 'x' + '~~ '.repeat(n)],
	['email literals', 5000, (n) => 'a@'.repeat(n)],
	['email literals after underscore runs', 2500, (n) => 'a_._'.repeat(n) + 'b@c.de ' + 'y@z_._b@c.de_'.repeat(n)],
	['underscore runs in an email literal', 5000, (n) => 'a_-'.repeat(n) + 'b@c.de'],
	['email literals after text without underscores', 5000, (n) => 'a '.repeat(n) + 'a_@b.co '.repeat(n)],
	['escapes in an email literal', 5000, (n) => '\\_'.repeat(n) + 'b@c.de'],
	['underscores in an email domain', 5000, (n) => 'a@b' + '_'.repeat(n) + 'c.de ' + 'a@b.c_-'.repeat(n)],
	['www literals', 5000, (n) => 'www.'.repeat(n)],
	['http literals', 5000, (n) => 'http://'.repeat(n)],
	['http literals in unclosed brackets', 5000, (n) => '[http://a.b/*'.repeat(n)],
	[
		'brackets after an http literal in a bracket',
		5000,
		(n) => '[http://a.b '.repeat(n) + '[a'.repeat(n) + ']'.repeat(n),
	],
	['http literals with invalid domains in a bracket', 5000, (n) => '[' + 'http://a_b/'.repeat(n)],
	['www literals with invalid domains in a bracket', 5000, (n) => '[' + 'www._'.repeat(n)],
	['www literals after image openers', 5000, (n) => '![lwww.a.b'.repeat(n)],
	['asterisks in an http literal', 5000, (n) => 'http://a.b?' + '*'.repeat(n) + 'a'],
	['literal after underscores', 5000, (n) => 'x_'.repeat(n) + '.www.a_b'],
	['dots in a literal', 5000, (n) => 'www.a' + '.'.repeat(n) + '/x'],
];

type Render = (markdown: string) => unknown;

// One run of `repeat` renders, in ms per render.
function time(render: Render, markdown: string, repeat: number): number {
	const start = performance.now();

	for (let i = 0; i < repeat; i++) {
		render(markdown);
	}

	return (performance.now() - start) / repeat;
}

// The best of interleaved runs of each render, which leaves out pauses for garbage collection and load from other tests.
function best(runs: [render: Render, markdown: string, repeat: number][]): number[] {
	const times = runs.map(() => Infinity);

	for (let run = 0; run < RUNS; run++) {
		for (const [i, [render, markdown, repeat]] of runs.entries()) {
			times[i] = Math.min(times[i], time(render, markdown, repeat));
		}
	}

	return times;
}

for (const [name, n, make] of CASES) {
	// A real regression fails every attempt; a retry absorbs a run slowed by other work on the machine.
	test(`linear on ${name}`, { retry: 2, timeout: 60_000 }, () => {
		for (const render of [markdownToHtml, markdownToMdast]) {
			expectLinear(render, make, n);
		}
	});
}

test.each<[string, number, (n: number) => string]>([
	['nested bullet lists on one line', 5000, (n) => '- '.repeat(n) + 'a'],
	['nested ordered lists on one line', 5000, (n) => '1. '.repeat(n) + 'a'],
	['nested quotes on one line', 5000, (n) => '> '.repeat(n) + 'a'],
	['nested footnotes on one line', 5000, (n) => '[^a]: '.repeat(n) + 'x'],
	['quotes and lists nested in turn', 2500, (n) => '> - '.repeat(n) + 'a'],
	['item content after a blank line in nested lists', 5000, (n) => '- '.repeat(n) + 'a\n\n' + '  '.repeat(n) + 'b\n'],
	['image openers', 5000, (n) => '!a'.repeat(n)],
	['digits after emphasis', 5000, (n) => '*a*' + '1'.repeat(n)],
])('linear on %s in markdownToMarkdown', { retry: 2 }, (_, n, make) => {
	expectLinear(markdownToMarkdown, make, n);
});

const syntax = [math(), mathml(), directives(), cjk()];
const syntaxToHtml = (markdown: string) => markdownToHtml(markdown, { syntax });
const syntaxToMarkdown = (markdown: string) => markdownToMarkdown(markdown, { syntax });

test.each<[string, number, (n: number) => string]>([
	['math', 10000, (n) => '$a$ '.repeat(n)],
	['math openers', 10000, (n) => '$a '.repeat(n)],
	['math runs of two lengths', 10000, (n) => '$$a$ '.repeat(n)],
	['link and math openers', 10000, (n) => '[$'.repeat(n)],
	['math fences with a dollar sign after them', 10000, (n) => '$$ a $'.repeat(n)],
	['math blocks', 5000, (n) => '$$ a\n$$\n'.repeat(n)],
	['emphasis next to CJK punctuation', 10000, (n) => '漢**「a」'.repeat(n)],
	['tags outside of formulas', 10000, (n) => 'a ' + '<b>'.repeat(n)],
	['formulas in HTML blocks', 10000, (n) => '<div>\n' + '<math>\n\n</math>\n'.repeat(n)],
	['blank lines in a formula', 2500, (n) => '<div>\n<math>\n' + 'a\n\n'.repeat(n) + '</math>'],
	['unfinished formulas in HTML blocks', 10000, (n) => '<div>\n<math>\n\n'.repeat(n)],
	['self-closing formulas with a blank line in HTML blocks', 5000, (n) => '<div>\n<math\n\n/>\n\n'.repeat(n)],
	['HTML blocks without formulas', 2500, (n) => '<div>\n\n'.repeat(n)],
	['unclosed labels', 5000, (n) => ':::a['.repeat(n)],
	['lines of unclosed labels', 5000, (n) => ':::a[\n'.repeat(n)],
	['nested labels', 5000, (n) => ':::a' + '['.repeat(n) + ']'.repeat(n)],
	['brackets in code in labels', 5000, (n) => ':::a[' + '`]`['.repeat(n) + ']'],
	['unclosed attributes', 5000, (n) => ':::a{' + 'b="'.repeat(n)],
	['attributes', 10000, (n) => ':::a{' + 'b '.repeat(n) + '}'],
	['classes', 10000, (n) => ':::a{' + '.b'.repeat(n) + '}'],
	['spaces in attributes', 20000, (n) => ':::a{b' + ' '.repeat(n)],
	['directives', 5000, (n) => ':::a\n'.repeat(n)],
	['lines in nested directives', 5000, (n) => '::::a\n'.repeat(100) + 'x\n'.repeat(n)],
])('linear on %s', { retry: 2, timeout: 60_000 }, (_, n, make) => {
	expectLinear(syntaxToHtml, make, n);
	expectLinear(syntaxToMarkdown, make, n);
});

test.each<[string, (n: number) => string]>([
	['tags', (n) => '<mi>x</mi>'.repeat(n)],
	['unclosed tags and quotes', (n) => `<a'"`.repeat(n)],
	['unclosed comments', (n) => '<!--'.repeat(n)],
])('linear on %s in a formula in a heading with an ID', { retry: 2 }, (_, make) => {
	const options = { syntax, plugins: [headingIds()] };

	expectLinear(
		(markdown) => markdownToHtml(markdown, options),
		(n) => `# <math>${make(n)}`,
		10000,
	);
});

test('linear on lazy lines after quotes in a directive', { retry: 2, timeout: 60_000 }, () => {
	// Not in markdownToMarkdown, which writes all the quote markers on each line.
	expectLinear(syntaxToHtml, (n) => ':::a\n' + '>'.repeat(n) + 'b\n' + 'c\n'.repeat(n), 2500);
});

test('linear on line endings before block syntax in inline code in markdownToMarkdown', { retry: 2 }, () => {
	expectLinear(markdownToMarkdown, (n) => '`' + 'a\n=b'.repeat(n) + '`', 10000);
});

test('linear on a long run of spaces before a line ending, and on a long list, in markdownToHast', { retry: 2 }, () => {
	expectLinear(markdownToHast, (n) => 'a' + ' '.repeat(n) + 'b\nc', 10000);
	expectLinear(markdownToHast, (n) => '- a\n'.repeat(n), 5000);
});

test('linear on nested links with unsafe URLs from plugins in markdownToHast', { retry: 2 }, () => {
	const nest: Plugin = {
		name: 'nest',
		root(root, ctx) {
			let node: object = { type: 'text', value: 'a' };

			for (let i = ctx.textContent(root).length; i > 0; i--) {
				node = { type: 'link', url: 'javascript:x', children: [{ type: 'text', value: 'b' }, node] };
			}

			ctx.replace(root.children[0], { type: 'paragraph', children: [node] } as never);
		},
	};

	expectLinear(
		(markdown) => markdownToHast(markdown, { plugins: [nest] }),
		(n) => 'x'.repeat(n),
		4000,
	);
});

test('linear on text with and without characters to escape in markdownToMarkdown', { retry: 2 }, () => {
	expectLinear(markdownToMarkdown, (n) => 'word '.repeat(n), 20000);
	expectLinear(markdownToMarkdown, (n) => 'a' + '1'.repeat(n) + '-', 100_000);
	expectLinear(markdownToMarkdown, (n) => '1'.repeat(n) + '.', 100_000);
	expectLinear(markdownToMarkdown, (n) => 'a' + ' '.repeat(n) + '&amp; b', 100_000);
	expectLinear(markdownToMarkdown, (n) => 'a* '.repeat(n), 10000);
});

test('linear on lines in inline HTML in markdownToMarkdown', { retry: 2 }, () => {
	// Indented by five columns in the source, the lines of `* *` don't start a list there, but would in the output.
	expectLinear(markdownToMarkdown, (n) => 'a <!--' + '\n     * *\nb'.repeat(n) + '\n-->', 10000);
});

test('linear on blank HTML blocks from plugins in markdownToMarkdown', { retry: 2 }, () => {
	// Each looks back past the blank ones before it for the block that decides its indentation.
	const blank: Plugin = { name: 'blank', paragraph: (node, ctx) => ctx.replace(node, { type: 'html', value: '' }) };
	const render = (markdown: string) => markdownToMarkdown(markdown, { plugins: [blank] });

	expectLinear(render, (n) => '- a\n\n' + 'b\n\n'.repeat(n), 1000);
});

test('linear on deletes from plugins nested at their edges in markdownToMarkdown', { retry: 2 }, () => {
	// Each level has its own text after the delete it contains, and all of them end up in the outermost one.
	const nest: Plugin = {
		name: 'nest',
		root(root, ctx) {
			const levels = ctx.textContent(root).length;
			let node: object = { type: 'text', value: 'a' };

			for (let i = 0; i < levels; i++) {
				node = { type: 'delete', children: [node, { type: 'text', value: ' b' }] };
			}

			ctx.replace(root.children[0], { type: 'paragraph', children: [node] } as never);
		},
	};

	expectLinear(
		(markdown) => markdownToMarkdown(markdown, { plugins: [nest] }),
		(n) => 'x'.repeat(n),
		1000,
	);
});

test('linear on a task item after many definitions in markdownToMarkdown', { retry: 2 }, () => {
	expectLinear(markdownToMarkdown, (n) => '- ' + '[a]: /u\n  '.repeat(n) + '[ ] b', 1000);
});

test('linear on hard breaks after an unpaired backtick in markdownToMdast', { retry: 2 }, () => {
	expectLinear(markdownToMdast, (n) => '`' + 'a\\\n'.repeat(n), 10000);
	expectLinear(markdownToMdast, (n) => '> `' + 'a\\\n> '.repeat(n), 10000);
});

test(
	'linear on closers that the rule of 3 keeps from many openers in markdownToMarkdown',
	{ retry: 2, timeout: 60_000 },
	() => {
		expectLinear(markdownToMarkdown, (n) => ' **a'.repeat(n) + 'a*b*a'.repeat(n) + 'a** '.repeat(n), 8000);
	},
);

test('linear on nested images, links and lists in markdownToMarkdown and htmlToMarkdown', { retry: 2 }, () => {
	expectLinear(markdownToMarkdown, (n) => '![***x*** '.repeat(n) + 'z' + '](u)'.repeat(n), 1000);
	expectLinear(markdownToMarkdown, (n) => '![***x*** '.repeat(n) + 'z' + '][r]'.repeat(n) + '\n\n[r]: u', 1000);
	expectLinear(htmlToMarkdown, (n) => '<a href=u><object>'.repeat(n) + '&nbsp;'.repeat(50 * n), 60);
	expectLinear(htmlToMarkdown, (n) => '<ul><li>a</li>' + '<ul><li>b</li></ul>'.repeat(n), 1000);
	expectLinear(htmlToMarkdown, (n) => '<ul><li>a<blockquote>'.repeat(n), 30);
});

test('linear on nested emphasis in htmlToMarkdown', { retry: 2 }, () => {
	// The sizes stay below the depth limit at 4n.
	expectLinear(htmlToMarkdown, (n) => '<b><i>'.repeat(n) + 'x', 60);
	expectLinear(htmlToMarkdown, (n) => '<del>'.repeat(n) + 'x', 120);
	expectLinear(htmlToMarkdown, (n) => '<b>'.repeat(100) + 'a<b>b</b>'.repeat(n), 1000);
	expectLinear(htmlToMarkdown, (n) => '<i>x<b>y'.repeat(n), 60);
	expectLinear(htmlToMarkdown, (n) => '<i>a</i><b>b</b>'.repeat(n), 1000);
	expectLinear(htmlToMarkdown, (n) => '<i>a</i>'.repeat(n), 2000);
});

test('linear on line breaks in a list item in htmlToMarkdown', { retry: 2 }, () => {
	expectLinear(htmlToMarkdown, (n) => '<ul><li>a' + '<br>'.repeat(n) + 'b', 5000);
});

test('linear on stray content in a table in markdownToMarkdown', { retry: 2 }, () => {
	// A paragraph for each `p`, and a row with one for each `r`.
	const write = (input: string) => {
		const paragraph = { type: 'paragraph', children: ['a'] };
		const row = { type: 'tableRow', children: [paragraph] };
		const table = { type: 'table', children: Array.from(input, (type) => (type === 'r' ? row : paragraph)) };

		return markdownToMarkdown('x', {
			plugins: [{ name: 'table', root: (root, ctx) => ctx.replace(root.children[0], table) }],
		});
	};

	expectLinear(write, (n) => 'p'.repeat(n) + 'pr'.repeat(n), 1000);
});

test.each<[string, number, (n: number) => string]>([
	[
		'spaces before a line ending in a table in a table',
		10000,
		(n) => '<table><td><table><td><pre>a' + ' '.repeat(n) + 'b\nc',
	],
	['empty rows in a pre', 5000, (n) => '<pre>a<table>' + '<tr><td>'.repeat(n) + 'b'],
	['cells that span two columns', 5000, (n) => '<table><tr>' + '<td colspan=2>a'.repeat(n)],
	['cells that span two rows', 5000, (n) => '<table><tr>' + '<td rowspan=2>a'.repeat(n) + '<tr>' + '<td>b'.repeat(n)],
	[
		'options in nested elements',
		2000,
		(n) => '<select>' + '<div>'.repeat(400) + '<option><b>x</b></option>'.repeat(n),
	],
])('linear on %s in htmlToMdast', { retry: 2 }, (_, n, make) => {
	expectLinear(htmlToMdast, make, n);
});

test('linear on cells that span many columns in htmlToMarkdown, until they throw', { retry: 2 }, () => {
	const spans = (html: string) => {
		try {
			htmlToMarkdown(html);
		} catch (error) {
			expect(error).toStrictEqual(TOO_LARGE);
		}
	};

	expectLinear(spans, (n) => '<table><tr>' + '<td colspan=1000>a'.repeat(n), 2000);
});

// The depth limit bounds nesting, so these stay linear without the shortcuts (`flow` and `expand` in
// html/converter.ts, `hasFlow` in html/wrap.ts), but each paragraph would pass through all the levels
// around it: 6 to 10 times as long as the same paragraphs without them, instead of about 1.2.
const DEEP_RATIO = 4;

test.each([
	['divs with text', '<div>a'.repeat(500)],
	['divs', '<div>'.repeat(500)],
	['links and divs', '<a href=x><div>'.repeat(250)],
])('paragraphs in nested %s near the depth limit take about as long as without them', { retry: 2 }, (_, prefix) => {
	const paragraphs = '<p>a</p>'.repeat(8000);

	htmlToMdast(prefix + paragraphs);

	const [flat, deep] = best([
		[htmlToMdast, paragraphs, 1],
		[htmlToMdast, prefix + paragraphs, 1],
	]);

	expect(deep / flat).toBeLessThan(DEEP_RATIO);
});

// Each level searches the content inside it again for links, until that throws.
test('content in nested audio throws', () => {
	expect(() => htmlToMdast('<audio>'.repeat(450) + '<em>a</em>'.repeat(5000) + '<hr>')).toThrow(TOO_LARGE);
});

// Each paragraph would be copied into every delete around it, until that throws.
test('paragraphs in nested deletes throw in linear time', { retry: 2 }, () => {
	const deletes = (html: string) => expect(() => htmlToMdast(html)).toThrow(TOO_LARGE);

	expectLinear(deletes, (n) => '<del>'.repeat(500) + '<p>a</p>'.repeat(n), 2000);
});

const TOO_LARGE = new RangeError('picomark: the output would be too large');
// 100 KB of input lets output that writes stored content again spend about 3 MB, and the output reach about 14 MB, so
// what throws with it and writes less than that throws from spending, not from the end check.
const FILLER = 'x'.repeat(100_000) + '\n\n';
const table = (rows: number) => '|' + 'a|'.repeat(1000) + '\n|' + '-|'.repeat(1000) + '\n' + 'x\n'.repeat(rows);
const withPlugin = (markdown: string) => markdownToHtml(markdown, { plugins: [noop] });
const hast = (markdown: string) => JSON.stringify(markdownToHast(markdown));
// Each `é` writes `%C3%A9`.
const definition = (n: number) => '[a]: /' + 'é'.repeat(n) + '\n\n';
const square = (n: number) => '|a'.repeat(n) + '|\n' + '|-'.repeat(n) + '|\n';

test.each<[string, (input: string) => string, (n: number) => string, number, number]>([
	// 999 empty cells per row, 10 characters each.
	['padded table rows in markdownToHast', hast, table, 100, 400],
	['link references in markdownToHast', hast, (n) => definition(500) + '[a] '.repeat(n), 500, 2000],
	[
		// Like remark, trees keep the line endings as written.
		'reference titles in markdownToHast',
		hast,
		(n) => '[a]: / "' + 't\r\n'.repeat(500) + '"\r\n\r\n' + '[a] '.repeat(n),
		1500,
		4000,
	],
])('output that writes stored content again spends from the budget: %s', (_, render, make, small, large) => {
	render(FILLER + make(small));
	expect(() => render(FILLER + make(large))).toThrow(TOO_LARGE);
});

// Each input writes about n² characters, past the limit for both n and 4n. Measuring the output only once it's done
// would take quadratic time.
test.each<[string, (input: string) => string, (n: number) => string, number]>([
	['padded table rows', markdownToHtml, (n) => square(n) + 'x\n'.repeat(n), 500],
	['padded table rows with a plugin', withPlugin, (n) => square(n) + 'x\n'.repeat(n), 500],
	['references in table cells', markdownToHtml, (n) => definition(n) + square(n) + '|[a]'.repeat(n), 1000],
	['link references', markdownToHtml, (n) => definition(n) + '[a] '.repeat(n), 1000],
	['link references in paragraphs', markdownToHtml, (n) => definition(n) + '[a]\n\n'.repeat(n), 1000],
	['image references', markdownToHtml, (n) => definition(n) + '![a]'.repeat(n), 1000],
	['link references with a plugin', withPlugin, (n) => definition(n) + '[a] '.repeat(n), 1000],
	[
		'link references in footnotes',
		markdownToHtml,
		(n) =>
			definition(n) +
			Array.from({ length: n / 10 }, (_, i) => `[^${i}]: ` + '[a] '.repeat(10) + '\n\n').join('') +
			Array.from({ length: n / 10 }, (_, i) => `[^${i}]`).join(' '),
		1000,
	],
	// The title is 2n characters once escaped, n as written.
	['reference titles', markdownToHtml, (n) => '[a]: / "' + '&'.repeat(n) + '"\n\n' + '[a] '.repeat(n), 1500],
	['nested quote prefixes', markdownToMarkdown, (n) => '> '.repeat(n) + 'a\n' + 'b\n'.repeat(n), 1000],
])('output that grows faster than the input throws in linear time: %s', { retry: 2 }, (_, render, make, n) => {
	expectLinear((input) => expect(() => render(input)).toThrow(TOO_LARGE), make, n);
});

// Encoding and escaping again for each reference, or adding up empty cells, takes several hundred megabytes before the limit
// throws, and running out of memory ends the process, so these run in one with a small heap. With the second plugin, the
// tree has the references and the rows, and `HtmlRenderer` writes them.
test.each([
	['URLs', "'[a]: </' + '&'.repeat(30_000) + '>\\n\\n' + '*[a]* ~ '.repeat(34_000)"],
	['encoded URLs', "'[a]: </' + '%20'.repeat(10_000) + '>\\n\\n' + '[a] '.repeat(240_000)"],
	['titles', "'[a]: / \"' + '&'.repeat(30_000) + '\"\\n\\n' + '[a] '.repeat(68_000)"],
	['short table rows', "'|a'.repeat(500) + '\\n' + '|-'.repeat(500) + '\\n' + 'x\\n'.repeat(150_000)"],
])('output that throws for its size takes little memory: %s', (_, markdown) => {
	const script = `
		import { markdownToHtml } from ${JSON.stringify(import.meta.resolve('../../core/src/index.ts'))};

		for (const plugins of [[], [{ name: 'noop', heading() {} }], [{ name: 'noop', linkReference() {}, tableRow() {} }]]) {
			try {
				markdownToHtml(${markdown}, { plugins }, () => undefined);
			} catch (error) {
				console.log(error.message);
			}
		}
	`;
	// Node.js 22.12 only reads TypeScript with this flag.
	const flags = ['--max-old-space-size=160', '--experimental-strip-types', '--input-type=module'];
	const output = execFileSync(process.execPath, [...flags, '-e', script], { encoding: 'utf8', stdio: 'pipe' });

	expect(output).toBe(`${TOO_LARGE.message}\n`.repeat(3));
});

test('linear on references whose URL and title a plugin replaces', { retry: 2 }, () => {
	const plugin: Plugin = {
		name: 'replace',
		linkReference(node, ctx) {
			ctx.setAttribute(node, 'href', '#');
			ctx.setAttribute(node, 'title', 't');
		},
	};

	expectLinear(
		(markdown) => markdownToHtml(markdown, { plugins: [plugin] }),
		(n) => '[a]: /' + 'é'.repeat(n) + ' "' + '&'.repeat(n) + '"\n\n' + '[a] '.repeat(n),
		1000,
	);
});

test('markdownToHast spends for the cells that pad short table rows and the newlines between them', () => {
	expect(() => markdownToHast(table(80))).toThrow(TOO_LARGE);
});

test('markdownToHast spends for the nodes of footnote references and back-references', () => {
	const spend = vi.spyOn(Budget.prototype, 'spend');

	const spent = (convert: (markdown: string) => unknown) => {
		spend.mockClear();
		convert('[^a]: x\n\n' + '[^a] '.repeat(1000));

		return spend.mock.calls.reduce((sum, [n]) => sum + n, 0);
	};

	// Each reference adds a link and its text; each back-reference a link and its text, and after the first a space
	// and a `sup` with its number and text. Their strings spend too.
	expect(spent(markdownToHast) - spent(markdownToMdast)).toBeGreaterThan(ELEMENT_COST * (2 * 1000 + 2 + 5 * 999));
	spend.mockRestore();
});

// Each node weighs 10 characters plus its strings, as docs/security.md describes the limit. What markdownToHast spends
// covers the tree it returns, so the limit holds for any size.
test.each<[string, string, Plugin[]?]>([
	['footnote references', '[^a]: x\n\n' + '[^a] '.repeat(10_000)],
	[
		'footnotes',
		Array.from({ length: 10_000 }, (_, i) => `[^${i}]`).join(' ') +
			'\n\n' +
			Array.from({ length: 10_000 }, (_, i) => `[^${i}]: x`).join('\n\n'),
	],
	['nested quotes', '> '.repeat(30_000) + 'a'],
	['nested lists', ('- '.repeat(30) + 'a\n').repeat(10_000)],
	['nested tasks', ('- '.repeat(20) + '[ ] a\n').repeat(10_000)],
	['tasks', '- [ ] a\n'.repeat(2000) + '\n- [x]\n'.repeat(2000)],
	['code blocks', '```js\nx\n```\n'.repeat(2000)],
	['inline code', '`x` '.repeat(2000)],
	['ordered lists', '1234567. a\n\n- b\n\n'.repeat(2000)],
	['padded table rows', table(60)],
	['tables', '| a |\n| - |\n\n'.repeat(2000)],
	// Percent-encoding makes each URL 9 times as long.
	['encoded URLs', '[map](東京) ![map](東京) '.repeat(2000)],
	['one footnote', 'a[^1]\n\n[^1]: b'],
	['empty aligned cells', '|' + 'a|'.repeat(20) + '\n|' + ':-:|'.repeat(20) + '\n' + '|\n'.repeat(2400)],
	['wide aligned table', '|' + 'a|'.repeat(1000) + '\n|' + ':-:|'.repeat(1000) + '\n' + 'x\n'.repeat(41)],
	[
		'list starts from plugins',
		'1. a\n\n<!---->\n\n'.repeat(2000),
		[{ name: 'start', list: (node, ctx) => ctx.set(node, 'start', 123456789012345) }],
	],
])('markdownToHast trees stay within the limit or throw: %s', (_, markdown, plugins) => {
	const spend = vi.spyOn(Budget.prototype, 'spend');
	let tree: HastRoot;

	try {
		tree = markdownToHast(markdown, { plugins });
	} catch (error) {
		expect(error).toStrictEqual(TOO_LARGE);
		spend.mockRestore();

		return;
	}

	const spent = spend.mock.calls.reduce((sum, [n]) => sum + n, 0);
	let weight = 0;

	spend.mockRestore();

	for (const stack: HastNode[] = [tree]; stack.length;) {
		const node = stack.pop()!;

		weight += 10 + (node.value?.length ?? 0);
		weight += Object.values(node.properties ?? {}).reduce((sum: number, value) => sum + String(value).length, 0);
		stack.push(...(node.children ?? []));
	}

	expect(weight).toBeLessThanOrEqual(spent);
	expect(weight).toBeLessThanOrEqual(1_000_000 + 20 * markdown.length);
});

test("markdownToHast doesn't build or spend for the reference URL and title that a plugin replaces", () => {
	const plugin: Plugin = {
		name: 'replace',
		linkReference(node, ctx) {
			ctx.setAttribute(node, 'href', '#');
			ctx.setAttribute(node, 'title', 't');
		},
	};
	// 2.4 MB of URLs and 1.6 MB of titles, if built for each reference.
	const long = '[a]: /' + 'é'.repeat(1000) + ' "' + 't'.repeat(4000) + '"\n\n';

	expect(JSON.stringify(markdownToHast(long + '[a] '.repeat(400), { plugins: [plugin] }))).not.toContain('%C3%A9');

	const image: Plugin = { name: 'src', imageReference: (node, ctx) => ctx.setAttribute(node, 'src', '#') };

	expect(JSON.stringify(markdownToHast(definition(1000) + '![a] '.repeat(1000), { plugins: [image] }))).not.toContain(
		'%C3%A9',
	);
});

// A plugin like GitHub alerts, which reads the first child of each quote.
test('linear on nested quotes whose children a plugin reads after an edit', { retry: 2 }, () => {
	const plugin: Plugin = {
		name: 'alerts',
		blockquote(node, ctx) {
			first(node);
			ctx.setAttribute(node, 'class', 'alert');
		},
	};

	expectLinear(
		(markdown) => markdownToHtml(markdown, { plugins: [plugin] }),
		(n) => '> '.repeat(n) + 'a\n\nb',
		2000,
	);
});

test.each<[string, (n: number) => string]>([
	['CRLF', (n) => 'a\r\n'.repeat(n)],
	['NUL', (n) => '`' + '\0'.repeat(n) + '`'],
])('linear on text with %s that a plugin reads many times', { retry: 2 }, (_, make) => {
	const before = (root: NodeView, ctx: Context) => {
		for (let i = 0; i < ctx.source.length; i++) {
			ctx.textContent(root);
		}
	};

	expectLinear((markdown) => markdownToHtml(markdown, { plugins: [{ name: 'read', before }] }), make, 1000);
});

test.each<[string, Omit<Plugin, 'name'>, (n: number) => string]>([
	['siblings', { paragraph: (node, ctx) => void ctx.parent(node)!.children }, (n) => 'a\n\n'.repeat(n)],
	[
		'align',
		{ tableCell: (node, ctx) => void (ctx.parent(ctx.parent(node)!) as NodeView<'table'>).align },
		(n) => square(n),
	],
])('linear on a plugin that reads the %s of every node', { retry: 2 }, (name, visitors, make) => {
	expectLinear((markdown) => markdownToHtml(markdown, { plugins: [{ name, ...visitors }] }), make, 5000);
});

test('plugins that edit and read the siblings of many nodes throw', () => {
	const paragraph = (node: NodeView, ctx: Context) => {
		ctx.insertAfter(node, { type: 'thematicBreak' });
		first(ctx.parent(node)!);
	};

	const run = (n: number) => markdownToHtml('a\n\n'.repeat(n), { plugins: [{ name: 'edit', paragraph }] });

	run(5000);
	expect(() => run(20_000)).toThrow(new RangeError('picomark: plugins read too much of the document'));
});

test('plugins that read the text of many nested nodes throw, also after they catch that', () => {
	const errors: unknown[] = [];

	const blockquote = (node: NodeView, ctx: Context) => {
		try {
			ctx.textContent(node);
		} catch (error) {
			errors.push(error);
		}
	};

	markdownToHtml('> '.repeat(3000) + 'a', { plugins: [{ name: 'read', blockquote }] });
	expect(errors).toHaveLength(0);

	// Each read also pays for the length of the text.
	markdownToHtml('> '.repeat(5000) + 'x'.repeat(1_500_000), { plugins: [{ name: 'read', blockquote }] });
	expect(errors).not.toHaveLength(0);
	errors.length = 0;

	// The first reads walk 20 nodes per character and 10 million more.
	markdownToHtml('> '.repeat(16_000) + 'a', { plugins: [{ name: 'read', blockquote }] });
	expect(errors.length).toBeGreaterThan(15_000);
	expect(errors.at(-1)).toStrictEqual(new RangeError('picomark: plugins read too much of the document'));
}, 60_000);

test('plugins that read too much and catch that can still look up unchanged definitions', () => {
	const errors: unknown[] = [];
	const urls: unknown[] = [];
	const plugin: Plugin = {
		name: 'read',
		blockquote(node, ctx) {
			try {
				ctx.textContent(node);
			} catch (error) {
				errors.push(error);
			}
		},
		linkReference: (node, ctx) => void urls.push(ctx.definition(node)?.url),
	};

	markdownToHtml('> '.repeat(16_000) + 'a\n\n[a]\n\n[a]: /u', { plugins: [plugin] });
	expect(errors).not.toHaveLength(0);
	expect(urls).toStrictEqual(['/u']);
}, 60_000);

test('plugins that walk the descendants of many nested nodes throw', () => {
	const blockquote = (node: NodeView, ctx: Context) => void [...ctx.descendants(node, 'heading')];
	const run = (n: number) => markdownToHtml('> '.repeat(n) + 'a', { plugins: [{ name: 'walk', blockquote }] });

	run(3000);
	expect(() => run(16_000)).toThrow(new RangeError('picomark: plugins read too much of the document'));
});

test('trees and Markdown add no cells to short table rows, so they can have many', () => {
	expect(markdownToMdast(table(4000)).children[0].children).toHaveLength(4001);
	expect(markdownToMarkdown(table(4000))).toContain('\n| x |\n');
});

test('markdownToMarkdown writes tables unaligned once their padding has used up the budget', () => {
	// 100 KB of padding each, for 1.6 KB.
	const wide = '| a |\n| - |\n| ' + 'x'.repeat(1000) + ' |\n' + '| b |\n'.repeat(100) + '\n';
	const tables = markdownToMarkdown(wide.repeat(40)).split('\n\n');

	expect(tables[0]).toContain('| b' + ' '.repeat(999) + ' |');
	expect(tables[38]).toBe(wide.trim());
});

test("markdownToMarkdown's table padding leaves the budget to the content after it", () => {
	// Padding just under what the budget allows, then 2000 tables that each pad a little, then a rule.
	const big = '| a |\n| - |\n| ' + 'x'.repeat(1000) + ' |\n' + '| b |\n'.repeat(1877) + '\n';
	const tiny = '| ab |\n| -- |\n| a |\n\n';

	expect(markdownToMarkdown(big + tiny.repeat(2000) + '***')).toMatch(/\n\*\*\*\n$/);
});

test.each<[string, (n: number) => string, number, number]>([
	// Each row adds 999 cells.
	['column spans', (n) => '<table>' + '<tr><td colspan=1000>x'.repeat(n), 100, 1000],
	// Each of the 1000 rows below gets a cell for each of the first row's cells.
	['row spans', (n) => '<table><tr>' + '<td rowspan=1000>x'.repeat(n) + '<tr><td>y'.repeat(1000), 100, 1000],
	['padding', (n) => '<table><tr>' + '<td>x'.repeat(1000) + '<tr><td>x'.repeat(n), 100, 1000],
	// Each delete writes its paragraphs again after each of the rules, which each end it.
	['passes over nested deletes', (n) => '<del>'.repeat(500) + '<hr>'.repeat(n), 1000, 8000],
	// Each paragraph is copied into every delete around it.
	['copies of nested deletes', (n) => '<del><p>x</p>'.repeat(n), 200, 500],
	['links copied around flow', (n) => '<a href="/' + 'u'.repeat(n) + '">' + '<div>x</div>'.repeat(n), 500, 2000],
	// Each `日` of the base is stored as `%E6%97%A5`.
	[
		'non-ASCII URLs resolved against a base',
		(n) => '<base href="https://a.example/' + '日'.repeat(n) + '/">' + '<a href=x>x</a> '.repeat(n),
		200,
		1000,
	],
	[
		'URLs resolved against a base',
		(n) => '<base href="https://a.example/' + 'a'.repeat(n) + '/">' + '<a href=x>x</a> '.repeat(n),
		500,
		2000,
	],
	[
		'root-relative URLs under a long host',
		(n) => '<base href="http://' + 'a'.repeat(n) + '/">' + '<a href="/y">z</a>'.repeat(n),
		200,
		2000,
	],
	// Each spends for the whole base, though it writes little or none of it.
	[
		'URLs that climb out of a long base',
		(n) => '<base href="http://a/' + 'x/'.repeat(n) + '">' + '<a href="../y">z</a>'.repeat(n),
		200,
		2000,
	],
	[
		'absolute URLs under a long base',
		(n) => '<base href="http://a/' + 'a'.repeat(n) + '">' + '<a href="http://b/y">z</a>'.repeat(n),
		200,
		2000,
	],
	[
		'images under a base with a long query',
		(n) => '<base href="http://a/?' + 'q'.repeat(n) + '">' + '<img src="#y">'.repeat(n),
		200,
		2000,
	],
	// The parser reopens the link, with its URL, in each paragraph.
	['reopened elements', (n) => '<p><a href=' + 'x'.repeat(n) + '>x' + '<p>x'.repeat(n), 100, 1000],
])('htmlToMdast spends from the budget for what it adds: %s', (_, make, small, large) => {
	htmlToMdast(make(small));
	expect(() => htmlToMdast(make(large))).toThrow(TOO_LARGE);
});

test('the APIs that return strings check their size', () => {
	const check = vi.spyOn(Budget.prototype, 'check');

	for (const render of [markdownToHtml, withPlugin, markdownToMarkdown, htmlToMarkdown]) {
		check.mockImplementationOnce(() => {
			throw TOO_LARGE;
		});
		expect(() => render('a'), render.name).toThrow(TOO_LARGE);
	}

	check.mockRestore();
});

// 100 KB added by a plugin lets markdownToHast pad 100 more rows of 999 cells, at 20 characters each with the newlines.
const ADDED = 'y'.repeat(100_000);
const first = (root: NodeView) => root.children[0];

test.each<[string, number, (root: NodeView, ctx: Context) => void]>([
	['strings', 100, (root, ctx) => ctx.replace(first(first(root)), ADDED)],
	['nodes', 100, (root, ctx) => ctx.replace(first(first(root)), { type: 'text', value: ADDED })],
	['fields', 100, (root, ctx) => ctx.set(first(first(root)), 'value', ADDED)],
	[
		'titles',
		100,
		(root, ctx) => ctx.replace(first(first(root)), { type: 'link', url: '', title: ADDED, children: [] }),
	],
	['code meta', 100, (root, ctx) => ctx.replace(first(root), { type: 'code', value: '', meta: ADDED })],
	[
		'element names',
		100,
		(root, ctx) => ctx.replace(first(root), { type: 'paragraph', data: { hName: ADDED }, children: [] }),
	],
	['attributes', 100, (root, ctx) => ctx.setAttribute(first(root), 'title', ADDED)],
	['attribute names', 100, (root, ctx) => ctx.setAttribute(first(root), ADDED, true)],
	[
		// Their 100,000 newlines in markdownToHast spend too.
		'empty nodes',
		60,
		(root, ctx) =>
			ctx.insertAfter(
				first(root),
				Array.from({ length: 100_000 }, () => ({ type: 'thematicBreak' })),
			),
	],
	[
		'reference labels',
		100,
		(root, ctx) =>
			ctx.replace(first(first(root)), {
				type: 'linkReference',
				identifier: 'a',
				label: ADDED,
				referenceType: 'full',
				children: [],
			}),
	],
	// 6 MB for the original and 6 MB for the copy: missing any of the copy's 3 parts leaves too little.
	[
		'copies',
		600,
		(root, ctx) => {
			ctx.replace(first(root), {
				type: 'paragraph',
				data: { hName: ADDED, hProperties: { title: ADDED } },
				children: [{ type: 'text', value: ADDED }],
			});
			ctx.insertAfter(first(root), first(root));
		},
	],
])('content that plugins add counts toward the budget: %s', (_, rows, before) => {
	// markdownToHast spends for the cells it adds, where output strings may be larger.
	const markdown = 'p\n\n' + table(rows);

	expect(() => markdownToHast(markdown, { plugins: [noop] })).toThrow(TOO_LARGE);
	markdownToHast(markdown, { plugins: [{ name: 'add', before }] });
});

test.each(['value', 'extra', 'label'])('every string of a tree node spends from the budget: %s', (field) => {
	const tree = new Tree(new Budget(0), '');
	const strings = { value: '', extra: null, label: null, [field]: 'x'.repeat(1_000_000) };

	expect(() => tree.make(TEXT, 0, strings.value!, strings.extra, strings.label, 0, 0)).toThrow(TOO_LARGE);
});

// The output stays small in memory, as each line shares its prefix, but its length would pass the engine's limit.
test.each([
	['one deep quote', '> '.repeat(20_000) + 'a\n' + 'b\n'.repeat(20_000)],
	['many deep quotes', ('> '.repeat(1000) + 'a\n' + 'b\n'.repeat(1000) + '\n').repeat(300)],
])('markdownToMarkdown throws its own error before line prefixes reach the longest string: %s', (_, markdown) => {
	expect(() => markdownToMarkdown(markdown)).toThrow(TOO_LARGE);
});

test('the end check throws when the output is more than 1 MB plus 128 times the input', () => {
	const budget = new Budget(10);

	expect(budget.check('x'.repeat(1_001_280))).toHaveLength(1_001_280);
	expect(() => budget.check('x'.repeat(1_001_281))).toThrow(
		new RangeError('picomark: the output would be too large'),
	);
	// Footnote back-references, the largest output real documents write, come to about 70 times the input.

	// V8 can't make a string of 1 MB plus 128 times this input.
	expect(() => new Budget(10_000_000).fit(500_000_001)).toThrow(TOO_LARGE);
});

test("attributes that plugins add to references don't pay for repeating a long URL", () => {
	const plugin: Plugin = { name: 'target', linkReference: (node, ctx) => ctx.setAttribute(node, 'target', '_blank') };
	const links = (length: number) => `[a]: /${'u'.repeat(length)}\n\n` + '[a] '.repeat(10_000);

	markdownToHtml(links(100), { plugins: [plugin] });
	expect(() => markdownToHtml(links(1000), { plugins: [plugin] })).toThrow(TOO_LARGE);
});

test.each<[string, (root: NodeView, ctx: Context) => void]>([
	['fields', (root, ctx) => ctx.set(first(first(root)), 'url', ADDED)],
	// The second node is invalid, after the first was checked.
	['insertions', (root, ctx) => ctx.insertAfter(first(root), [ADDED, { type: 'nope' } as never])],
	['attributes that are no strings', (root, ctx) => ctx.insertAfter(first(root), [ADDED, withClass(Symbol('s'))])],
	[
		'attributes that throw as strings',
		(root, ctx) =>
			ctx.insertAfter(first(root), [
				ADDED,
				withClass({
					toString() {
						throw new TypeError('no');
					},
				}),
			]),
	],
])('content that plugins fail to add counts nothing toward the budget: %s', (_, edit) => {
	const before = (root: NodeView, ctx: Context) => expect(() => edit(root, ctx)).toThrow(TypeError);

	expect(() => markdownToHtml('p\n\n' + table(200), { plugins: [{ name: 'add', before }] })).toThrow(TOO_LARGE);
});

function withClass(item: unknown): never {
	return { type: 'paragraph', children: [], data: { hProperties: { className: [item] } } } as never;
}

test('plugins can add more than their input allows', () => {
	const added = 'y'.repeat(2_000_000);
	const before = (root: NodeView, ctx: Context) => ctx.replace(first(first(root)), { type: 'text', value: added });

	expect(markdownToHtml('p', { plugins: [{ name: 'add', before }] })).toBe(`<p>${added}</p>\n`);
});

test.each<[string, Omit<Plugin, 'name'>, (n: number) => string]>([
	[
		'a field of a node with a long attribute',
		{
			heading: (node, ctx) => ctx.setAttribute(node, 'class', node.children.map(String)),
			link: (node, ctx) => ctx.set(ctx.parent(node)!, 'depth', 2),
		},
		(n) => '# ' + '[x](y) '.repeat(n),
	],
	[
		'a long `url` to what it already is',
		{
			emphasis(node, ctx) {
				const link = ctx.parent(node) as NodeView<'link'>;

				ctx.set(link, 'url', link.url.replace(/^http:/, 'https:'));
			},
		},
		(n) => '[' + '*a* '.repeat(n) + '](http://' + 'u'.repeat(400 * n) + ')',
	],
	[
		'title of a link whose long `url` it reads',
		{
			emphasis(node, ctx) {
				const link = ctx.parent(node) as NodeView<'link'>;

				ctx.set(link, 'title', 't');
				void link.url;
			},
		},
		(n) => '[' + '*a* '.repeat(n) + '](/' + 'u'.repeat(20 * n) + ')',
	],
	[
		'alt of an image with a long attribute',
		{
			emphasis(node, ctx) {
				const image = ctx.parent(node)!.children[0];

				if (ctx.getAttribute(image, 'class') === undefined) {
					ctx.setAttribute(image, 'class', ctx.parent(node)!.children.map(String));
				}

				ctx.set(image, 'alt', 'a');
			},
		},
		(n) => '![x](u)' + ' *a*'.repeat(n),
	],
	[
		'hName of a table whose `align` it reads',
		{
			tableCell(node, ctx) {
				const parent = ctx.parent(ctx.parent(node)!) as NodeView<'table'>;

				if (parent.align!.length > 0) {
					ctx.set(parent, 'hName', 'x-y');
				}
			},
		},
		(n) => '|' + 'a|'.repeat(n) + '\n|' + ':-|'.repeat(n),
	],
])('linear on a plugin that sets %s many times', { retry: 2 }, (_, visitors, make) => {
	expectLinear((markdown) => markdownToHtml(markdown, { plugins: [{ name: 'set', ...visitors }] }), make, 2000);
});

const readsData = (edits: boolean): Plugin => ({
	name: 'data',
	paragraph: (node, ctx) => ctx.setAttribute(node, 'class', 'a '.repeat(node.children.length)),
	emphasis(node, ctx) {
		const parent = ctx.parent(node)!;

		if (edits) {
			ctx.setAttribute(parent, 'id', 'x');
		}

		void parent.data;
	},
});

test('linear on a plugin that reads the `data` of a node with a long attribute many times', { retry: 2 }, () => {
	expectLinear(
		(markdown) => markdownToHtml(markdown, { plugins: [readsData(false)] }),
		(n) => '*a* '.repeat(n),
		2000,
	);
});

test('a plugin that reads the `data` of a node with a long attribute after each of many edits throws', () => {
	expect(markdownToHtml('*a* '.repeat(500), { plugins: [readsData(true)] })).toContain('id="x"');
	expect(() => markdownToHtml('*a* '.repeat(20_000), { plugins: [readsData(true)] })).toThrow(
		'plugins read too much of the document',
	);
});

test('linear on a plugin that sets a `url` to one of two long, similar ones many times', { retry: 2 }, () => {
	const urls: string[] = [];
	const plugin: Plugin = {
		name: 'swap',
		before: () => void (urls.length = 0),
		definition: (node) => void urls.push(node.url),
		emphasis(node, ctx) {
			ctx.set(ctx.parent(node) as NodeView<'link'>, 'url', urls[(swaps += 1) % 2]!);
		},
		link: (node) => void node.url,
	};
	let swaps = 0;

	expectLinear(
		(markdown) => markdownToMdast(markdown, { plugins: [plugin] }),
		(n) => {
			const url = 'u'.repeat(50 * n);

			return `[a]: /${url}1\n[b]: /${url}2\n\n[${'*a* '.repeat(n)}](/u)`;
		},
		8000,
	);
});

test('plugins can read the `data` of many nodes with a long `src`', () => {
	const src = 'data:image/png;base64,' + 'A'.repeat(1_000_000);
	const plugin: Plugin = {
		name: 'inline',
		image(node, ctx) {
			ctx.setAttribute(node, 'src', src);
			void node.data;
			ctx.setAttribute(node, 'loading', 'lazy');
			void node.data;
		},
	};

	expect(markdownToHtml('![a](u) '.repeat(40), { plugins: [plugin] })).toContain('loading="lazy"');
});

test('a plugin that looks up definitions after each of many edits throws', () => {
	const plugin: Plugin = {
		name: 'edit',
		definition: (node, ctx) => ctx.remove(node),
		linkReference: (node, ctx) => void ctx.definition(node),
	};
	const label = 'é'.repeat(900);
	const make = (n: number) =>
		'[b]: x\n\n' + Array.from({ length: n }, (_, i) => `[${i}${label}]: u\n\n[b]\n\n`).join('');

	expect(markdownToHtml(make(50), { plugins: [plugin] })).toContain('<p>');
	expect(() => markdownToHtml(make(2000), { plugins: [plugin] })).toThrow('plugins read too much of the document');
});

test('content that plugins add and remove again counts nothing toward the budget', () => {
	const before = (root: NodeView, ctx: Context) => {
		ctx.set(first(first(root)), 'value', ADDED);
		ctx.set(first(first(root)), 'value', 'p');
	};

	expect(() => markdownToHtml('p\n\n' + table(200), { plugins: [{ name: 'add', before }] })).toThrow(TOO_LARGE);
});

test.each([
	['text', 'x'.repeat(100_000) + '\n\n' + 'y'.repeat(100_000)],
	// Each builds a link with its URL and text, 3 times its length.
	['autolinks', 'www.a.co '.repeat(20_000)],
	['text in a list in a quote', '> - ' + 'x'.repeat(100_000)],
])("content that plugins read doesn't count toward the budget: %s", (_, markdown) => {
	expect(creditAfterEdit(markdown, (node, ctx) => ctx.setAttribute(node, 'title', 'q'))).toBeLessThan(100);
});

test('content that plugins add counts in full when content they read builds smaller', () => {
	const credit = creditAfterEdit('\\*'.repeat(100_000), (node, ctx) =>
		ctx.insertAfter(node, { type: 'html', value: ADDED }),
	);

	expect(credit).toBeGreaterThanOrEqual(100_000);
});

// What the budget grows by when a plugin edits the first paragraph of `'p\n\n' + markdown`, then builds the pending
// inline content of the others.
function creditAfterEdit(markdown: string, edit: (node: NodeView, ctx: Context) => void): number {
	const grow = vi.spyOn(Budget.prototype, 'grow');
	let edited = false;
	const plugin: Plugin = {
		name: 'edit',
		paragraph(node, ctx) {
			if (edited) {
				first(node);
			} else {
				edited = true;
				edit(node, ctx);
			}
		},
	};

	markdownToHtml('p\n\n' + markdown, { plugins: [plugin] });

	const credit = grow.mock.lastCall![0];

	grow.mockRestore();

	return credit;
}

test('content that plugins remove leaves the budget as it was', () => {
	// About 1.5 MB of padding, which the 100 KB paragraph pays for.
	const markdown = 'x'.repeat(100_000) + '\n\n| a |\n| - |\n| ' + 'x'.repeat(1000) + ' |\n' + '| b |\n'.repeat(1500);
	const before = (root: NodeView, ctx: Context) => ctx.remove(first(root));

	expect(markdownToMarkdown(markdown, { plugins: [{ name: 'remove', before }] })).toContain(
		'| b' + ' '.repeat(999) + ' |',
	);
});

test('nothing refills the budget', () => {
	const budget = new Budget(10);

	for (const n of [-1, Number.NaN, Infinity]) {
		expect(() => budget.spend(n)).toThrow(TOO_LARGE);
	}

	// A negative row span counts as 1, so it can't take back the cells its column span adds.
	const negative = '<table><tr><td rowspan=-99999999999 colspan=1000>a</table>';
	const base = '<base href="https://a.example/' + 'a'.repeat(2000) + '/">' + '<a href=x>x</a> '.repeat(2000);

	expect(htmlToMdast(negative).children[0].children![0].children).toHaveLength(1000);
	expect(() => htmlToMdast(negative + base)).toThrow(TOO_LARGE);
});

// Labels of `%` and `%25` all give the id `%25`, so each footnote searches for a free one.
test('linear on footnote labels that give the same id', { retry: 2 }, () => {
	const label = (i: number) => Array.from({ length: 14 }, (_, bit) => ((i >> bit) & 1 ? '%25' : '%')).join('');

	const make = (n: number) => {
		const labels = Array.from({ length: n }, (_, i) => label(i));

		return labels.map((l) => `[^${l}]`).join('\n') + '\n\n' + labels.map((l) => `[^${l}]: x`).join('\n\n');
	};

	expectLinear(markdownToHtml, make, 1000);
});

test('the `heading` option of toc() takes linear time with many matching headings in containers', () => {
	const plugins = [toc({ heading: 'contents' })];

	expectLinear(
		(markdown) => markdownToHtml(markdown, { plugins }),
		(n) => '> # contents\n\n'.repeat(n),
		20_000,
	);
}, 10_000);

function expectLinear(render: Render, make: (n: number) => string, n: number): void {
	const small = make(n);
	const large = make(4 * n);

	render(large);

	const repeat = Math.ceil(MIN_RUN_MS / time(render, small, 1));
	const [smallTime, largeTime] = best([
		[render, small, repeat],
		[render, large, Math.ceil(repeat / 4)],
	]);

	expect(largeTime / smallTime, render.name).toBeLessThan(MAX_RATIO);
}

test('linear on a task after definitions, with plugins', { retry: 2 }, () => {
	const tree = (markdown: string) => markdownToHtml(markdown, { plugins: [noop] });

	expectLinear(tree, (n) => '- ' + '[a]: /u\n  '.repeat(n) + '[x] t\n\n' + '  p\n\n'.repeat(n), 10_000);
});

// The n-to-4n check missed this one: the quadratic part stays small next to parsing until the input is large, so this
// compares the two paths on one large input instead.
test('the tree path takes about as long as the direct path on a long delimiter run', () => {
	const markdown = '*'.repeat(100_000) + 'x' + ' x*'.repeat(100_000);
	const tree = (input: string) => markdownToHtml(input, { plugins: [noop] });

	tree(markdown);

	const [direct, plugins] = best([
		[markdownToHtml, markdown, 1],
		[tree, markdown, 1],
	]);

	expect(plugins / direct).toBeLessThan(MAX_TREE_RATIO);
});

// Deep nesting in many paragraphs, whose cost per paragraph the n-to-4n check can't see.
test('markdownToMarkdown takes about as long as markdownToMdast on nested emphasis', () => {
	const markdown = ('*'.repeat(166) + '_' + '*a'.repeat(200) + '\n\n').repeat(100);

	markdownToMarkdown(markdown);

	const [parse, write] = best([
		[markdownToMdast, markdown, 1],
		[markdownToMarkdown, markdown, 1],
	]);

	expect(write / parse).toBeLessThan(MAX_TREE_RATIO);
});

// V8 runs out of stack on a regex that repeats a group millions of times.
test('markdownToMarkdown handles millions of characters after a `<`, and of blank lines before plugin HTML', () => {
	const digits = '<' + '1'.repeat(9_000_000);
	const insert: Plugin = {
		name: 'insert',
		paragraph(node, ctx) {
			ctx.replace(node, { type: 'html', value: '\n'.repeat(4_000_000) + ' <b>' });
		},
	};

	// Compared here, as a failing `toBe` would print them.
	expect(markdownToMarkdown(digits) === digits + '\n').toBe(true);
	expect(markdownToMarkdown('a', { plugins: [insert] })).toBe('<b>\n');
}, 15_000);
