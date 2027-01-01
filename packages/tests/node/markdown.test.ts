import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { PHRASING, Unsafe } from '../../core/src/markdown/escape.ts';
import { examples, fixtures, readJson } from './helpers.ts';
import type { Context, MarkdownToMarkdownOptions, NodeView, Plugin } from '@picomark/node';

// remark-stringify output, written by `pnpm --filter @picomark/tests generate`: spec.json with plain remark, the rest
// with remark-gfm and remark-frontmatter.
const expected: Record<string, string[]> & { fixtures: Record<string, string> } = readJson('markdown.json');

// Examples whose trees or output differ from remark's, by kind of difference.
const REMARK_DIFFERENCES = new Set([
	// Markdown output: inline code is written on one line.
	'spec.json 335',
	'spec.json 337',
	'spec.json 640',
	'spec.json 641',
	// Trees: labels have no indentation.
	'spec.json 541',
	// Markdown output: labels are written on one line.
	'spec.json 208',
	// Markdown output: every unsafe character gets an escape.
	'spec.json 520',
	'spec.json 590',
	'spec.json 592',
	// Markdown output: footnote references are escaped like their definitions.
	'footnotes.json 12',
	// Markdown output: no spaces before an HTML block.
	'spec.json 150',
	'spec.json 183',
	'spec.json 184',
	'spec.json 191',
	// GFM: extended protocol autolinks (`mailto:`, `xmpp:`), which remark lacks.
	'gfm-spec.json 633',
	'gfm-spec.json 634',
	'gfm-spec.json 635',
]);

// Markdown output: spans in or next to spans of their kind are written as one.
const FLATTENED = new Set(
	[369, 373, 389, 407, 408, 409, 417, 418, 419, 425, 426, 427, 432, 461, 463, 464, 465, 466, 468].map(
		(example) => `spec.json ${example}`,
	),
);

// HTML from markdownToHtml with nested and adjacent spans of one kind as one.
function flattenSpans(html: string): string {
	const depth: Record<string, number> = { em: 0, strong: 0 };

	return html
		.replace(/<(\/?)(em|strong)>/g, (tag, close: string, name: string) => {
			const nested = close ? --depth[name] : depth[name]++;

			return nested ? '' : tag;
		})
		.replace(/<\/(em|strong)><\1>/g, '');
}

for (const file of ['spec.json', 'gfm-spec.json', 'footnotes.json']) {
	const options = file === 'spec.json' ? { gfm: false, frontmatter: false } : {};

	for (const [i, { name, markdown }] of examples(file).entries()) {
		test(`markdownToMarkdown matches remark-stringify on ${name}`, () => {
			const output = markdownToMarkdown(markdown, options);

			if (FLATTENED.has(name)) {
				expect(output, 'listed in FLATTENED').not.toBe(expected[file][i]);
				expect(markdownToHtml(output, options)).toBe(flattenSpans(markdownToHtml(markdown, options)));
			} else if (REMARK_DIFFERENCES.has(name)) {
				expect(output, 'listed in REMARK_DIFFERENCES').not.toBe(expected[file][i]);
			} else {
				expect(output).toBe(expected[file][i]);
			}
		});
	}
}

test.each(fixtures)('markdownToMarkdown matches remark-stringify on the $name fixture', ({ name, markdown }) => {
	const output = markdownToMarkdown(markdown);

	if (name !== 'medium') {
		return expect(output).toBe(expected.fixtures[name]);
	}

	// Markdown output: its code spans that continue on the next line are written on one line.
	expect(output).not.toBe(expected.fixtures[name]);
	expect(output.replace(/\s+/g, ' ')).toBe(expected.fixtures[name].replace(/\s+/g, ' '));
	expect(markdownToHtml(output)).toBe(markdownToHtml(markdown));
});

const setText = (map: Record<string, string>): Plugin => ({
	name: 'set',
	text(node, ctx) {
		const value = ctx.textContent(node);

		if (value in map) {
			ctx.set(node, 'value', map[value]);
		}
	},
});

const setField = (type: string, field: string, value: string): Plugin => ({
	name: 'set',
	[type]: (node: NodeView, ctx: Context) => ctx.set(node, field as 'value', value),
});

test('edited content is escaped for its context, like remark-stringify', () => {
	const cases: [string, Plugin[], string][] = [
		['[r]: /u "t"', [setField('definition', 'title', 'a\r# b')], '[r]: /u "a&#xD;\\# b"\n'],
		['[r]: /u "t"', [setField('definition', 'title', 'a\n # b')], '[r]: /u "a\n&#x20;\\# b"\n'],
		['> [r]: /u "t"', [setField('definition', 'title', 'a\n\t> b')], '> [r]: /u "a\n> &#x9;\\> b"\n'],
		['a\n\nb', [setText({ a: 'w\t\nb', b: 'é\n\né' })], 'w&#x9;\nb\n\né&#xA;&#xA;é\n'],
		['a\\\nX', [setText({ X: ' w' })], 'a\\\n&#x20;w\n'],
		['```x\nc\n```', [setField('code', 'lang', 'a\tb')], '```a&#x9;b\nc\n```\n'],
		['a\n\nb\n\nc', [setText({ a: '*a', b: '# b', c: '1. c' })], '\\*a\n\n\\# b\n\n1\\. c\n'],
		['a', [setText({ a: 'x\n===' })], 'x\n\\===\n'],
		// Not a table's delimiter row.
		['a\n\nb', [setText({ a: 'x\n-:', b: 'y\n:-' })], 'x\n\\-:\n\ny\n\\:-\n'],
		// remark's regex skips a character after a CRLF that became a space, so it keeps the second line ending, which
		// starts a block quote. picomark looks again.
		['`x`', [{ name: 'code', inlineCode: (node, ctx) => ctx.set(node, 'value', 'a\r\n>\n>b') }], '`a > >b`\n'],
		[
			'[x](/u)',
			[
				setText({ x: 'x]y' }),
				{
					name: 'url',
					link(node, ctx) {
						ctx.set(node, 'url', 'a b');
						ctx.set(node, 'title', 'say "hi"');
					},
				},
			],
			'[x\\]y](<a b> "say \\"hi\\"")\n',
		],
		[
			'a',
			[
				{
					name: 'code',
					text(node, ctx) {
						if (node.value === 'a') {
							ctx.replace(node, [
								{ type: 'inlineCode', value: 'a`b' },
								' ',
								{ type: 'emphasis', children: [' x'] },
							]);
						}
					},
				},
			],
			'``a`b`` *x*\n',
		],
		['| a |\n| - |\n| b |', [setText({ b: 'b|c' })], '| a    |\n| ---- |\n| b\\|c |\n'],
		[
			'---\ntitle: x\n---\n# H',
			[
				{
					name: 'yaml',
					yaml(node, ctx) {
						ctx.set(node, 'value', 'title: y');
					},
				},
			],
			'---\ntitle: y\n---\n\n# H\n',
		],
		[
			'- [ ] a\n\n3. b',
			[
				{
					name: 'list',
					listItem(node, ctx) {
						if (node.checked === false) {
							ctx.set(node, 'checked', true);
						}
					},
					list(node, ctx) {
						if (node.ordered) {
							ctx.set(node, 'start', 1);
						}
					},
				},
			],
			'* [x] a\n\n1. b\n',
		],
		[
			'p',
			[
				{
					name: 'insert',
					paragraph(node, ctx) {
						if (ctx.textContent(node) === 'p') {
							ctx.insertAfter(node, [
								{ type: 'paragraph', children: ['-'] },
								{ type: 'heading', depth: 2, children: ['a', { type: 'break' }, 'b'] },
							]);
						}
					},
				},
			],
			'p\n\n\\-\n\na\\\nb\n-\n',
		],
	];

	for (const [markdown, plugins, output] of cases) {
		expect(markdownToMarkdown(markdown, { plugins }), JSON.stringify(markdown)).toBe(output);
	}
});

test('markdownToMarkdown options turn off GFM and frontmatter', () => {
	expect(markdownToMarkdown('~~a~~ b|c')).toBe('~~a~~ b|c\n');
	expect(markdownToMarkdown('~~a~~ b|c', { gfm: false })).toBe('\\~~a~~ b|c\n');
	expect(markdownToMarkdown('+++\na\n+++')).toBe('+++\na\n+++\n');
	expect(markdownToMarkdown('---\na\n---', { frontmatter: false })).toBe('***\n\n## a\n');
	expect(markdownToMarkdown('')).toBe('');
});

test.each<[string, string, MarkdownToMarkdownOptions?]>([
	['**A **B** C**', '**A B C**'],
	['*a _b_ c*', '*a b c*'],
	['*a*_b_', '*ab*'],
	['~~a ~b~ c~~', '~~a b c~~'],
	['~~a~b~c~~', '~~abc~~'],
	['*a **b *c* [*d*](u)***', '*a __b c [d](u)__*'],
	// Markers next to each other differ, unless strong is all of an emphasis.
	['***a***', '***a***'],
	['***a*** b **_c_**', '***a*** b **_c_**'],
	['*a***b**', '*a*__b__'],
	['*a***b**', '_a_**b**', { emphasis: '_' }],
	['*a***b**', '_a_**b**', { emphasis: '_', strong: '_' }],
])('markdownToMarkdown writes %j as one span per kind, with markers that read back', (markdown, output, options) => {
	expect(markdownToMarkdown(markdown, options)).toBe(output + '\n');
	expect(markdownToMarkdown(output, options)).toBe(output + '\n');
	expect(markdownToHtml(output).replace(/<[^>]*>/g, '')).toBe(markdownToHtml(markdown).replace(/<[^>]*>/g, ''));
});

test('markdownToMarkdown classifies whole code points next to markers and underscores', () => {
	const strong = (value: string) => ({ type: 'strong', children: [{ type: 'text', value }] });

	for (const [children, output, html] of [
		[[strong('Tip 💡'), 'text'], '**Tip 💡**&#x74;ext', '<strong>Tip 💡</strong>text'],
		[['text', strong('💡 Tip')], 'tex&#x74;**💡 Tip**', 'text<strong>💡 Tip</strong>'],
		[[strong('a'), '💡'], '**a**💡', '<strong>a</strong>💡'],
		// Letters outside the BMP, one of which is whitespace when cut to 16 bits.
		[['𝒳', strong('𝒳'), '𒀀'], '𝒳**𝒳**𒀀', '𝒳<strong>𝒳</strong>𒀀'],
		[['💡_a b_💡 𝒳_a'], '💡\\_a b\\_💡 𝒳_a', '💡_a b_💡 𝒳_a'],
		// Letters and whitespace in the BMP.
		[['é_a b_é\u3000_a_\u3000'], 'é_a b_é\u3000\\_a\\_\u3000', 'é_a b_é\u3000_a_\u3000'],
		// An underscore next to a letter that gets encoded.
		[
			[strong('.'), '𝒳_b c_𝒳', strong('.')],
			'**.**&#x1D4B3;\\_b c\\_&#x1D4B3;**.**',
			'<strong>.</strong>𝒳_b c_𝒳<strong>.</strong>',
		],
		[
			[strong('.'), '\uFFFF_b c_\uFFFF', strong('.')],
			'**.**&#xFFFF;\\_b c\\_&#xFFFF;**.**',
			'<strong>.</strong>\uFFFF_b c_\uFFFF<strong>.</strong>',
		],
	] as const) {
		expect(markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children })] })).toBe(
			output + '\n',
		);
		expect(markdownToHtml(output)).toBe(`<p>${html}</p>\n`);
	}

	const letters = replaceWith({ type: 'paragraph', children: [strong('.'), 'a_b c_d', strong('.')] });

	expect(markdownToMarkdown('p', { emphasis: '_', strong: '_', plugins: [letters] })).toBe(
		'__.__&#x61;\\_b c\\_&#x64;__.__\n',
	);

	const deleted = { type: 'delete', children: ['.'] };
	const output = markdownToMarkdown('p', {
		plugins: [replaceWith({ type: 'paragraph', children: [deleted, 'a_b c_d', deleted] })],
	});

	expect(markdownToHtml(output)).toBe('<p><del>.</del>a_b c_d<del>.</del></p>\n');
});

test('markdownToMarkdown puts stray content of a table from plugins in rows and cells', () => {
	const paragraph = (value: string) => ({ type: 'paragraph', children: [value] });
	const list = {
		type: 'list',
		children: [{ type: 'listItem', children: [paragraph('a'), paragraph('<img src=x>')] }],
	};
	const cell = { type: 'tableCell', children: ['h'] };
	const row = (...children: object[]) => ({ type: 'tableRow', children });

	for (const [children, output] of [
		[[row(cell), row(list)], '| h                 |\n| ----------------- |\n| a<br>\\<img src=x> |\n'],
		[[row(cell), paragraph('x'), cell], '| h |   |\n| - | - |\n| x | h |\n'],
		[[row(row(cell), cell)], '| h | h |\n| - | - |\n'],
	] as const) {
		expect(markdownToMarkdown('p', { plugins: [replaceWith({ type: 'table', children })] })).toBe(output);
	}
});

test("markdownToMarkdown unwraps a delete at the edge of a delete behind empty leaves, so the tildes don't open a fence", () => {
	const one = { type: 'delete', children: [{ type: 'text', value: 'one' }] };

	for (const empty of [
		{ type: 'inlineCode', value: '' },
		{ type: 'text', value: '' },
		{ type: 'html', value: '' },
	]) {
		const children = [{ type: 'delete', children: [empty, one, { type: 'text', value: ' two' }] }];

		expect(markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children })] })).toBe(
			'~~one two~~\n',
		);
	}
});

test('markdownToMarkdown puts a blank line before a nested list that remark would read as text, making the item loose', () => {
	// Unlike CommonMark, remark reads a list that starts a container right after a paragraph line as text when it starts
	// at a number other than 1 or with an empty item (see compat.test.ts), so the item gets a blank line instead.
	expect(markdownToMarkdown('- a\n  - 7. b')).toBe('* a\n\n  * 7. b\n');
	expect(markdownToMarkdown('- a\n  - 1. +')).toBe('* a\n\n  * 1. -\n');
});

test('markdownToMarkdown keeps the words around a hard line break in an image description apart', () => {
	expect(markdownToMarkdown('![a\\\nb](u)')).toBe('![a b](u)\n');
	expect(markdownToMarkdown('![a\\\nb][c]\n\n[c]: u')).toBe('![a b][c]\n\n[c]: u\n');
});

test.each(['```\n\n```\n', '* ```\n\n  ```\n', '```\n```\n'])(
	'markdownToMarkdown keeps %j, code of one or no line',
	(code) => {
		expect(markdownToMarkdown(code)).toBe(code);
	},
);

test('markdownToMarkdown keeps an item with a table tight, unless the next block would become a row', () => {
	const tight = '* a\n  | h |\n  | - |\n  | c |\n  ```\n  x\n  ```\n  | h |\n  | - |\n  # b\n* c\n';
	const table = '<table><tr><th>h</th></tr></table>';

	expect(markdownToMarkdown(tight)).toBe(tight);

	// A line of only `>` ends a block quote without a blank line.
	const quote = '* a\n  > q\n  >\n  | h |\n  | - |\n* c\n';

	expect(markdownToMarkdown(quote)).toBe(quote);

	const rows = '<table><tr><th>h</th></tr><tr><td>c</td></tr></table>';

	expect(htmlToMarkdown(`<ul><li><blockquote>${rows}</blockquote>${rows}</li></ul>`)).toBe(
		'* > | h |\n  > | - |\n  > | c |\n  >\n  | h |\n  | - |\n  | c |\n',
	);
	expect(htmlToMarkdown(`<ul><li><ul><li>${rows}</li></ul>${rows}</li></ul>`)).toBe(
		'* * | h |\n    | - |\n    | c |\n\n  | h |\n  | - |\n  | c |\n',
	);
	expect(htmlToMarkdown(`<ul><li>a${table}${table}</li></ul>`)).toBe('* a\n\n  | h |\n  | - |\n\n  | h |\n  | - |\n');
});

test('markdownToMarkdown writes a table right after a paragraph in a tight item, like remark-stringify', () => {
	const table = {
		type: 'table',
		align: [null],
		children: [{ type: 'tableRow', children: [{ type: 'tableCell', children: ['h'] }] }],
	};
	const plugin: Plugin = {
		name: 'table',
		paragraph(node, ctx) {
			if (ctx.textContent(node) === 'a') {
				ctx.insertAfter(node, [table]);
			}
		},
	};

	expect(markdownToMarkdown('- a\n- b', { plugins: [plugin] })).toBe('* a\n  | h |\n  | - |\n* b\n');
	// Unless its header row would read as a delimiter row, which would take the paragraph as its header.
	expect(markdownToMarkdown('- a\n  | \\- |\n  | - |\n')).toBe('* a\n\n  | - |\n  | - |\n');
	// Only then: a header that would interrupt a paragraph otherwise keeps the list tight.
	expect(markdownToMarkdown('- a\n  | # h |\n  | - |\n- b')).toBe('* a\n  | # h |\n  | --- |\n* b\n');

	// Nor a header padded with an empty cell.
	const padded = {
		...table,
		align: [null, null],
		children: [{ type: 'tableRow', children: [{ type: 'tableCell', children: ['-'] }] }],
	};
	const insertPadded: Plugin = {
		name: 'padded',
		paragraph(node, ctx) {
			if (ctx.textContent(node) === 'a') {
				ctx.insertAfter(node, [padded]);
			}
		},
	};

	expect(markdownToMarkdown('- a\n- b', { plugins: [insertPadded] })).toBe('* a\n  | - |   |\n  | - | - |\n* b\n');

	// Without `align`, the header is padded to the widest row, so the list stays tight too.
	padded.align = [];
	padded.children.push({
		type: 'tableRow',
		children: [
			{ type: 'tableCell', children: ['1'] },
			{ type: 'tableCell', children: ['2'] },
		],
	});
	expect(markdownToMarkdown('- a\n- b', { plugins: [insertPadded] })).toBe(
		'* a\n  | - |   |\n  | - | - |\n  | 1 | 2 |\n* b\n',
	);
});

// Blocks by how they start and end, each with what separates it from every one of these blocks after it in a tight list
// item, in the same order: `.` is a line ending, `>` a line of only `>`, and `B` a blank line, which makes the item loose.
// `x` stands for text that differs between two blocks.
const SEPARATORS = {
	x: 'B.B....B.BB....>.....BB.',
	'### x': '........................',
	'x\\\ny\n===': '........................',
	'***': '........................',
	'```\nx\n```': '........................',
	'<!-- x -->': '........................',
	'<div>x</div>': 'BBBBBBBBBBBBBBBBBBBBBBBB',
	'<i>\nx\n</i>': 'BBBBBBBBBBBBBBBBBBBBBBBB',
	'| x |\n| - |\n| y |': 'B.B....BBBB.............',
	'| \\- |\n| - |': 'B.B....BBBB.............',
	'[x]: /u': '.......BBB.....>.....BB.',
	'> x': '>.>....>>>>BBBBB........',
	'> ***': '...........BBBBB........',
	'> | x |\n> | - |': '........>>.BBBBB........',
	'> [x]: /u': '>.>....>>>>BBBBB........',
	'> 7. x': '>.>....>>>>BBBBB........',
	'- x': 'B.B....BBBB.............',
	'- ```\n  x\n  ```': '........................',
	'- | x |\n  | - |': '........BB..............',
	'- <div>x</div>': '........................',
	'1. x': 'B.B....BBBB.............',
	'7. x': 'B.B....BBBB.............',
	'-\n- x': 'B.B....BBBB.............',
	'[^x]: x': 'B.B....BBBB.............',
};

test('markdownToMarkdown keeps any two blocks in a tight item apart for picomark and remark', () => {
	const remark = unified().use(remarkParse).use(remarkGfm);
	const block = (markdown: string, name: string) => markdownToMdast(markdown.replaceAll('x', name)).children[0];

	const write = (...children: object[]) => {
		const item = { type: 'listItem', spread: false, children };

		return markdownToMarkdown('p', { plugins: [replaceWith({ type: 'list', spread: false, children: [item] })] });
	};

	const content = (tree: object) =>
		JSON.stringify(tree, (key, value) => (key === 'position' || key === 'spread' ? undefined : value));
	const blocks = Object.keys(SEPARATORS);
	const separators = blocks.map((first) =>
		blocks
			.map((second) => {
				const pair = [block(first, 'a'), block(second, 'b')];
				const markdown = write(...pair);

				for (const tree of [markdownToMdast(markdown), remark.parse(markdown)]) {
					const [list] = tree.children as { children: { children: object[] }[] }[];

					expect(content(list.children[0].children), markdown).toBe(content(pair));
				}

				const between = markdown.slice(write(pair[0]).length);

				return { '\n': 'B', '  >\n': '>' }[/^(?: {2}>)?\n/.exec(between)?.[0] ?? ''] ?? '.';
			})
			.join(''),
	);

	expect(separators).toStrictEqual(Object.values(SEPARATORS));
});

test('markdownToMarkdown ends inline HTML from a plugin with a blank line before the next item or block quote', () => {
	const item = (...children: object[]) => ({ type: 'listItem', spread: false, children });
	const list = (...children: object[]) => ({ type: 'list', spread: false, children });
	const html = item({ type: 'html', value: '<b>x</b>' });
	const quote = { type: 'blockquote', children: [] };

	expect(markdownToMarkdown('p', { plugins: [replaceWith(list(html, html))] })).toBe('* <b>x</b>\n\n* <b>x</b>\n');
	expect(markdownToMarkdown('p', { plugins: [replaceWith(list(item(list(html), quote)))] })).toBe(
		'* * <b>x</b>\n\n  >\n',
	);
});

test('markdownToMarkdown keeps an item with a heading after a table tight with `setext`', () => {
	const heading = '* | h |\n  | - |\n  # b\n';

	expect(markdownToMarkdown(heading, { setext: true })).toBe(heading);
});

test('markdownToMarkdown keeps a table without rows apart from a paragraph before it', () => {
	const plugin: Plugin = {
		name: 'table',
		paragraph: (node, ctx) => ctx.insertAfter(node, { type: 'table', children: [] }),
	};

	expect(markdownToMarkdown('- a', { plugins: [plugin] })).toBe('* a\n\n  |  |\n');
});

test('markdownToMarkdown throws on inserted GFM and frontmatter nodes when they are off, like remark-stringify', () => {
	const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children });
	const gfmNodes = [
		{ type: 'table', children: [] },
		paragraph({ type: 'delete', children: ['a'] }),
		paragraph({ type: 'footnoteReference', identifier: 'a', label: 'a' }),
		{ type: 'footnoteDefinition', identifier: 'a', label: 'a', children: [] },
	];

	for (const node of gfmNodes) {
		expect(() => markdownToMarkdown('p', { gfm: false, plugins: [replaceWith(node)] })).toThrow(
			/with `gfm: false`/,
		);
		expect(() => markdownToMarkdown('p', { plugins: [replaceWith(node)] })).not.toThrow();
	}

	expect(() => markdownToMarkdown('p', { gfm: false, plugins: [replaceWith(gfmNodes[0])] })).toThrow(
		'picomark: can\'t write "table" nodes with `gfm: false`',
	);

	// remark-stringify without remark-gfm drops the checkbox instead.
	const task = { type: 'list', children: [{ type: 'listItem', checked: true, children: [paragraph('a')] }] };

	expect(markdownToMarkdown('p', { gfm: false, plugins: [replaceWith(task)] })).toBe('* a\n');
	expect(() =>
		markdownToMarkdown('p', { frontmatter: false, plugins: [replaceWith({ type: 'yaml', value: 'a: 1' })] }),
	).toThrow('picomark: can\'t write "yaml" nodes with `frontmatter: false`');
});

// Replaces the first paragraph with `node`.
const replaceWith = (node: object): Plugin => {
	let done = false;

	return {
		name: 'replace',
		paragraph(paragraph, ctx) {
			if (!done) {
				ctx.replace(paragraph, node as never);
			}

			done = true;
		},
	};
};

test('inserted lists and items without a boolean spread are spread only by an item with more than one child', () => {
	const item = (value: string, spread?: boolean) => ({
		type: 'listItem',
		spread,
		children: [{ type: 'paragraph', children: [value] }],
	});
	const list = (spread?: boolean, itemSpread?: boolean) => ({
		type: 'list',
		spread,
		children: [item('x', itemSpread), item('y', itemSpread)],
	});

	expect(markdownToMarkdown('p', { plugins: [replaceWith(list())] })).toBe('* x\n* y\n');
	expect(markdownToMarkdown('p', { plugins: [replaceWith(list(true))] })).toBe('* x\n\n* y\n');
	expect(markdownToHtml('p', { plugins: [replaceWith(list())] })).toBe('<ul>\n<li>x</li>\n<li>y</li>\n</ul>\n');

	const twoParagraphs = {
		type: 'listItem',
		children: [
			{ type: 'paragraph', children: ['x'] },
			{ type: 'paragraph', children: ['z'] },
		],
	};

	const loose = () => ({ plugins: [replaceWith({ type: 'list', children: [twoParagraphs, item('y')] })] });

	expect(markdownToMarkdown('p', loose())).toBe('* x\n\n  z\n* y\n');
	expect(markdownToHtml(markdownToMarkdown('p', loose()))).toBe(markdownToHtml('p', loose()));
	expect(markdownToHtml('p', loose())).toBe('<ul>\n<li>\n<p>x</p>\n<p>z</p>\n</li>\n<li>\n<p>y</p>\n</li>\n</ul>\n');
});

test('markdownToMarkdown escapes a reference without a definition as text, so nothing in it links', () => {
	const reference = (children: unknown[], type = 'linkReference') =>
		replaceWith({
			type: 'paragraph',
			children: [
				{ type, identifier: 'zz', label: 'zz', referenceType: 'full', children, alt: 'see www.a.com x' },
			],
		});

	for (const [plugin, output] of [
		[reference(['see www.a.com x']), '\\[see www\\.a.com x]\\[zz]\n'],
		[reference(['see http://a.com x']), '\\[see http\\://a.com x]\\[zz]\n'],
		[reference([], 'imageReference'), '!\\[see www\\.a.com x]\\[zz]\n'],
	] as const) {
		const markdown = markdownToMarkdown('p', { plugins: [plugin] });

		expect(markdown).toBe(output);
		expect(markdownToHtml(markdown)).not.toContain('<a');
	}

	// Inside a link's text, its brackets are escaped, so the link keeps its text.
	const image = { type: 'imageReference', identifier: 'zz', label: 'zz', referenceType: 'full', alt: 'b' };
	const markdown = markdownToMarkdown('p', {
		plugins: [
			replaceWith({ type: 'paragraph', children: [{ type: 'link', url: '/u', children: ['a ', image, ' c'] }] }),
		],
	});

	expect(markdown).toBe('[a !\\[b\\]\\[zz\\] c](/u)\n');
	expect(markdownToHtml(markdown)).toBe('<p><a href="/u">a ![b][zz] c</a></p>\n');
});

test('inserted references write their label if it matches their identifier', () => {
	const reference = (label: string) => ({
		type: 'paragraph',
		children: [{ type: 'linkReference', identifier: 'x', label, referenceType: 'full', children: ['x'] }],
	});

	const quote = (label: string) => ({
		type: 'blockquote',
		children: [reference(label), { type: 'definition', identifier: 'x', label, url: '/u' }],
	});

	expect(markdownToMarkdown('p', { plugins: [replaceWith(quote('X'))] })).toBe('> [x][X]\n>\n> [X]: /u\n');
	expect(markdownToMarkdown('p', { plugins: [replaceWith(quote('&#42;'))] })).toBe('> [x][x]\n>\n> [x]: /u\n');
	// Without a definition of its label, a reference reads back as text, so it's escaped as text.
	expect(markdownToMarkdown('p', { plugins: [replaceWith(reference('a'))] })).toBe('\\[x]\\[a]\n');
	expect(markdownToMarkdown('p\n\n[x]: /u', { plugins: [replaceWith(reference('<b>'))] })).toBe(
		'[x][x]\n\n[x]: /u\n',
	);
});

test('tables without rows are written like remark-stringify, and code in a heading as inline code', () => {
	expect(markdownToMarkdown('p', { plugins: [replaceWith({ type: 'table', children: [] })] })).toBe('|  |\n');

	// remark-stringify writes a fence, which ends the heading.
	const heading = { type: 'heading', depth: 1, children: [{ type: 'code', value: 'a\nb' }] };

	expect(markdownToMarkdown('p', { plugins: [replaceWith(heading)] })).toBe('# `a b`\n');
});

test.each<[string, MarkdownToMarkdownOptions, string]>([
	// Code spans go on one line, so their line endings don't make the heading setext, nor do HTML line endings before
	// a line that would start a block quote.
	['`a\nb`\n---', {}, '## `a b`\n'],
	['<i\n    > b\n---', {}, '## <i > b\n'],
	// A setext heading after a paragraph would need a blank line, which makes the item loose.
	['- a\n  # b', { setext: true }, '* a\n  # b\n'],
	['- - a\n  # b', { setext: true }, '* * a\n  # b\n'],
	['- > a\n  # b', { setext: true }, '* > a\n  >\n  b\n  =\n'],
	['- x\n\n- a\n  # b', { setext: true }, '* x\n\n* a\n  # b\n'],
	['- x\n\n- a\n  # b\n  c', { setext: true }, '* x\n\n* a\n  # b\n  c\n'],
	// After a definition without a title, a quote would read as one, which a backslash stops.
	['- [x]: /u\n  # "b\n  c', { setext: true }, '* [x]: /u\n  \\"b\n  ==\n  c\n'],
	['- [x]: /u\n  &#40;b)', {}, '* [x]: /u\n  \\(b)\n'],
	// A list that can't interrupt a paragraph, in a block quote.
	['- a\n  > 1.', {}, '* a\n  >\n  > 1.\n'],
	['- a\n  > 7. b', {}, '* a\n  >\n  > 7. b\n'],
	['- a\n  > - > 7. b', {}, '* a\n  >\n  > * > 7. b\n'],
	['- [x]: /u\n  > 7. b', {}, '* [x]: /u\n  >\n  > 7. b\n'],
	// A CR in a title would read back as a line ending.
	['[x]: /u "a&#13;b"\n\n[x]', {}, '[x]: /u "a&#xD;b"\n\n[x]\n'],
	// Spaces at the start of a line in a title would be dropped.
	['[x]: /u "a&#10;&#x20;b"\n\n[x]', {}, '[x]: /u "a\n&#x20;b"\n\n[x]\n'],
	['- [x]: /u\n  # b\n  c', { setext: true }, '* [x]: /u\n  b\n  =\n  c\n'],
	['- - [x]: /u\n  # b\n  c', { setext: true }, '* * [x]: /u\n  # b\n  c\n'],
	// The table needs a blank line after the definition, which makes the whole item loose.
	['- > a\n  >\n  [x]: /u\n  | b |\n  | - |', {}, '* > a\n\n  [x]: /u\n\n  | b |\n  | - |\n'],
	[
		'- a\n  # b\n  [x]: /u\n  | c |\n  | - |',
		{ setext: true, listItemIndent: 'mixed' },
		'*   a\n\n    b\n    =\n\n    [x]: /u\n\n    | c |\n    | - |\n',
	],
])('markdownToMarkdown writes %j the same on a second pass', (markdown, options, output) => {
	expect(markdownToMarkdown(markdown, options)).toBe(output);
	expect(markdownToMarkdown(output, options)).toBe(output);
});

test('inserted tables with fewer align entries than columns are written like remark-stringify', () => {
	const cell = (value: string) => ({ type: 'tableCell', children: [value] });
	const table = {
		type: 'table',
		align: ['left'],
		children: [
			{ type: 'tableRow', children: [cell('a')] },
			{ type: 'tableRow', children: [cell('1'), cell('2'), cell('3')] },
		],
	};

	expect(markdownToMarkdown('p', { plugins: [replaceWith(table)] })).toBe('| a  |\n| :- |\n| 1  | 2 | 3 |\n');
	// HTML and mdast keep `align` as given: like remark-rehype, rows render one cell per entry.
	expect(markdownToHtml('p', { plugins: [replaceWith(table)] })).toBe(
		'<table>\n<thead>\n<tr>\n<th align="left">a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td align="left">1</td>\n</tr>\n</tbody>\n</table>\n',
	);
	expect(markdownToMdast('p', { plugins: [replaceWith(table)] }).children[0].align).toStrictEqual(['left']);
});

test("markdownToMarkdown aligns a table unless the output budget can't pay for the padding", () => {
	const table = (rows: number) => '| a |\n| - |\n| ' + 'x'.repeat(1000) + ' |\n' + '| b |\n'.repeat(rows);

	expect(markdownToMarkdown(table(500))).toContain('| b' + ' '.repeat(999) + ' |');
	// About 2 MB of padding for 13 KB.
	expect(markdownToMarkdown(table(2000))).toBe(table(2000));

	// Many tables that each pad a little are aligned, whether parsed or built by a plugin.
	const wide = '| ' + 'a'.repeat(1000) + ' |\n| - |\n| b |\n\n';
	const aligned = markdownToMarkdown(wide.repeat(1200));

	expect(aligned.split('| b' + ' '.repeat(999) + ' |')).toHaveLength(1201);

	const cell = (value: string) => ({ type: 'tableCell', children: [{ type: 'text', value }] });
	const row = (value: string) => ({ type: 'tableRow', children: [cell(value)] });
	const built = { type: 'table', align: [null], children: [row('a'.repeat(1000)), row('b')] };
	const plugin: Plugin = { name: 'tables', paragraph: (node, ctx) => ctx.replace(node, built as never) };

	expect(markdownToMarkdown('p\n\n'.repeat(1200), { plugins: [plugin] })).toBe(aligned);
	// Delimiter dashes count too.
	expect(markdownToMarkdown('| a |\n| - |\n| b |', { stringLength: () => 1e7 })).toBe('| a |\n| - |\n| b |\n');

	// A column only the body has gets no delimiter, so its width adds nothing.
	const stringLength = (value: string) => (value === 'c' ? 1e9 : value.length);

	expect(markdownToMarkdown('| a |\n| - |\n| b | c |', { stringLength })).toBe('| a |\n| - |\n| b | c |\n');
});

test("markdownToMarkdown rejects a stringLength that isn't a finite, non-negative number", () => {
	for (const [size, got] of [
		[Number.NaN, 'NaN'],
		[-1, '-1'],
		[Infinity, 'Infinity'],
		[null, 'null'],
		['1', '"1"'],
	]) {
		expect(() => markdownToMarkdown('| a |\n| - |', { stringLength: () => size as number })).toThrow(
			`picomark: \`stringLength\` must return a finite, non-negative number, got ${got}`,
		);
	}
});

test("markdownToMarkdown takes remark-stringify's options and remark-gfm's table options", () => {
	const cases: [MarkdownToMarkdownOptions, string, string][] = [
		[{ bullet: '-' }, '* a', '- a\n'],
		[{ bulletOther: '+' }, '* a\n\n- b', '* a\n\n+ b\n'],
		[{ bulletOrdered: ')' }, '1. a', '1) a\n'],
		[{ closeAtx: true }, '# a', '# a #\n'],
		[{ emphasis: '_' }, '*a*', '_a_\n'],
		[{ strong: '_' }, '**a**', '__a__\n'],
		[{ fence: '~' }, '```js\na\n```', '~~~js\na\n~~~\n'],
		[{ incrementListMarker: false }, '1. a\n2. b', '1. a\n1. b\n'],
		[{ listItemIndent: 'tab' }, '* a', '*   a\n'],
		[{ listItemIndent: 'mixed' }, '* a\n* b\n\n- c\n\n  d', '* a\n* b\n\n-   c\n\n    d\n'],
		[{ quote: "'" }, '[a](/u "t")', "[a](/u 't')\n"],
		[{ quote: "'" }, '[a](/u "it\'s")', "[a](/u 'it\\'s')\n"],
		[{ resourceLink: true }, '<http://a.b>', '[http://a.b](http://a.b)\n'],
		[{ rule: '-' }, 'a\n\n***', 'a\n\n---\n'],
		// `---` at the start would open frontmatter.
		[{ rule: '-' }, '***\n\n***', '***\n\n---\n'],
		[{ rule: '_' }, '***', '___\n'],
		[{ setext: true }, '# a\n\n## b', 'a\n=\n\nb\n-\n'],
		[{ tightDefinitions: true }, '[a]: /u\n[b]: /v', '[a]: /u\n[b]: /v\n'],
		[{ tableCellPadding: false }, '| a | b |\n| - | - |', '|a|b|\n|-|-|\n'],
		// GitHub doesn't read `\\|` as the end of a cell.
		[{ tableCellPadding: false }, '| a \\\\ | b |\n| - | - |', '|a \\\\ |b|\n|-----|-|\n'],
		[{ tablePipeAlign: false }, '| a | bb |\n| - | - |\n| ccc | d |', '| a | bb |\n| - | - |\n| ccc | d |\n'],
		[{ stringLength: (value) => value.length * 2 }, '| a |\n| - |', '| a |\n| -- |\n'],
		[{ stringLength: () => 2.5 }, '| a |\n| :-: |', '| a |\n| :-: |\n'],
		[{ firstLineBlank: true }, 'x[^1]\n\n[^1]: a\n\n    b', 'x[^1]\n\n[^1]:\n    a\n\n    b\n'],
	];

	for (const [options, input, output] of cases) {
		expect(markdownToMarkdown(input, options), JSON.stringify(options)).toBe(output);
	}
});

test.each<[MarkdownToMarkdownOptions, string]>([
	[{ bullet: 'x' as never }, 'picomark: `bullet` must be one of `*`, `+`, `-`, got "x"'],
	[{ bullet: '-', bulletOther: '-' }, 'picomark: `bullet` and `bulletOther` must differ, both are `-`'],
	[{ bulletOrdered: 'x' as never }, 'picomark: `bulletOrdered` must be one of `.`, `)`, got "x"'],
	[{ emphasis: 'x' as never }, 'picomark: `emphasis` must be one of `*`, `_`, got "x"'],
	[{ fence: 'x' as never }, 'picomark: `fence` must be one of `` ` ``, `~`, got "x"'],
	[{ listItemIndent: 1 as never }, 'picomark: `listItemIndent` must be one of `one`, `tab`, `mixed`, got 1'],
	[{ quote: 'x' as never }, 'picomark: `quote` must be one of `"`, `\'`, got "x"'],
	[{ rule: 'x' as never }, 'picomark: `rule` must be one of `*`, `-`, `_`, got "x"'],
	[{ strong: 'x' as never }, 'picomark: `strong` must be one of `*`, `_`, got "x"'],
])('markdownToMarkdown rejects %j before parsing, like remark-stringify', (options, error) => {
	const plugin: Plugin = {
		name: 'never',
		root() {
			throw new Error('plugin ran');
		},
	};

	expect(() => markdownToMarkdown('a', { ...options, plugins: [plugin] })).toThrow(error);
});

test('markdownToMarkdown drops `mailto:` only for labels that parse back as an email autolink', () => {
	// remark-stringify writes `<script>`, which starts an HTML block.
	expect(markdownToMarkdown('[script](mailto:script)\n\nalert(1) [a@b.co](mailto:a@b.co)')).toBe(
		'[script](mailto:script)\n\nalert(1) <a@b.co>\n',
	);
});

test('markdownToMarkdown escapes footnote references like their definitions, so they still match', () => {
	const markdown = markdownToMarkdown('[^a&b]\n\n[^a&b]: note');

	expect(markdown).toBe('[^a&b]\n\n[^a&b]: note\n');
	expect(markdownToHtml(markdown)).toContain('<li id="user-content-fn-a&amp;b">');
});

test('markdownToMarkdown keeps ordered list numbers within 9 digits', () => {
	expect(markdownToMarkdown('999999999. a\n999999999. b')).toBe('999999999. a\n999999999. b\n');
});

test('markdownToMarkdown keeps a paragraph that starts with HTML out of an HTML block', () => {
	// A line of only an inline tag starts an HTML block, so it gets an encoded space.
	expect(markdownToMarkdown('<b>&#10;&lt;img src=x&gt;')).toBe('&#x20;<b>\n\\<img src=x>\n');
	expect(markdownToMarkdown('<a id="x"></a>\n<a id="y"></a>')).toBe('<a id="x"></a>\n<a id="y"></a>\n');
	expect(markdownToHtml(markdownToMarkdown('<b>&#10;&lt;img src=x&gt;'), { allowDangerousHtml: true })).toBe(
		'<p> <b>\n&lt;img src=x&gt;</p>\n',
	);
});

test('markdownToMarkdown encodes the start of a line only before HTML that the parser reads as an HTML block', () => {
	const html = (value: string): Plugin => ({ name: 'html', html: (node, ctx) => ctx.set(node, 'value', value) });

	expect(markdownToMarkdown('<b>x', { plugins: [html('<div>')] })).toBe('&#x20;<div>x\n');
	expect(markdownToMarkdown('<b>x', { plugins: [html('<!-x')] })).toBe('<!-xx\n');
	// HTML that starts a block only together with the text after it.
	expect(markdownToMarkdown('<b>- x\n\nlater', { plugins: [html('<!-')] })).toBe('&#x20;<!-- x\n\nlater\n');
	expect(markdownToMarkdown('<b>v>\n\nlater', { plugins: [html('<di')] })).toBe('&#x20;<div>\n\nlater\n');
	expect(markdownToMarkdown('a\\\n<b>v>', { plugins: [html('<di')] })).toBe('a\\\n&#x20;<div>\n');
	// A complete tag starts a block only at the start of a paragraph.
	expect(markdownToMarkdown('<b>r>', { plugins: [html('<b')] })).toBe('&#x20;<br>\n');
	expect(markdownToMarkdown('a\\\n<b>r>', { plugins: [html('<b')] })).toBe('a\\\n<br>\n');
});

test("markdownToMarkdown doesn't start a line with raw HTML whose block no blank line ends", () => {
	const markdown = markdownToMarkdown('# <script>&#10;<a@b.co>[x]\n\nlater');

	expect(markdown).toBe('&#x20;<script>\n<a@b.co>\\[x]\n============\n\nlater\n');
	expect(markdownToHtml(markdown)).toContain('<p>later</p>');
});

test('markdownToMarkdown escapes a footnote reference without a definition as text', () => {
	const reference = { type: 'footnoteReference', identifier: '<script>', label: '<script>' };
	const markdown = markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children: [reference] })] });

	expect(markdown).toBe('\\[^\\<script>]\n');
	expect(markdownToHtml(markdown)).toBe('<p>[^&lt;script&gt;]</p>\n');
});

test('markdownToMarkdown keeps blank lines out of titles', () => {
	const definition = { type: 'definition', identifier: 'a', label: 'a', url: 'u', title: 'x\n\n<img src=x>' };
	const markdown = markdownToMarkdown('p', { plugins: [replaceWith(definition)] });

	expect(markdown).toBe('[a]: u "x&#xA;\n\\<img src=x>"\n');
	expect(markdownToHtml(markdown + '\n[a]')).toBe('<p><a href="u" title="x\n\n&lt;img src=x&gt;">a</a></p>\n');
});

test('markdownToMarkdown keeps a hard break at the start of a paragraph', () => {
	expect(markdownToMarkdown('\\\na')).toBe('\\\na\n');
	expect(markdownToMarkdown('*\\\na*')).toBe('\\\n*a*\n');
});

test.each(['\u2028', '\u2029', '\uFEFF'])(
	'markdownToMarkdown keeps emphasis next to %j, which is not whitespace in CommonMark',
	(text) => {
		const emphasis: Plugin = {
			name: 'emphasis',
			inlineCode: (node, ctx) =>
				ctx.replace(node, { type: 'emphasis', children: [{ type: 'text', value: node.value }] }),
		};

		for (const markdown of ['a' + text + '`(x)`' + text + 'b', 'a`' + text + 'x' + text + '`b']) {
			expect(markdownToHtml(markdownToMarkdown(markdown, { plugins: [emphasis] }))).toBe(
				markdownToHtml(markdown, { plugins: [emphasis] }),
			);
		}
	},
);

test('markdownToMarkdown keeps a backslash before a blank line in a title', () => {
	const markdown = '[a]: b "x\\\\&#10;&#10;y"\n\n[a]';

	expect(markdownToMarkdown(markdown)).toBe('[a]: b "x\\\\&#xA;\ny"\n\n[a]\n');
	expect(markdownToHtml(markdownToMarkdown(markdown))).toBe(markdownToHtml(markdown));
});

test.each([
	['> ```\n  > ```', '<span>x</span>', '\n  >\n'],
	['- ```\n    ```', '<span>x</span>', '\n\n'],
	['[^b]: ```\n      ```', '<span>x</span>', '\n\n'],
	['> ```\n  > ```', '<!-- c -->\n<span>x</span>', '\n  >\n'],
	['> ```\n  > ```', '<div>\n\n<span>x</span>', '\n  >\n'],
	['```\n  ```', '<!-- c -->\n<span>x</span>', '\n\n'],
	['```\n  ```', '<!-- c -->\r<span>x</span>', '\n\n'],
	['> ```\n  > ```', '<div>\r\n\r\n<span>x</span>', '\n  >\n'],
])(
	'markdownToMarkdown keeps a definition out of the paragraph that HTML from a plugin ends %j with: %j',
	(block, value, separator) => {
		const math: Plugin = {
			name: 'math',
			code: (node, ctx) => ctx.replace(node, { type: 'html', value }),
		};
		const markdown = markdownToMarkdown('- ' + block + '\n  [a]: <img src=x onerror=alert(1)>', {
			plugins: [math],
		});

		// A quote ends with a line of only `>` instead of a blank line, which would make the item loose.
		expect(markdown).toContain('<span>x</span>' + separator + '  [a]: <img');
		expect(markdownToHtml(markdown)).not.toContain('<img');
	},
);

test('markdownToMarkdown escapes an `@` next to a `_` marker or an escaped underscore', () => {
	// GitHub would link `a@\\_b.co`.
	expect(markdownToMarkdown('a@\\_b.co')).toBe('a\\@\\_b.co\n');

	const strong = { type: 'strong', children: [{ type: 'text', value: 'b.co@' }] };
	const emphasis = { type: 'emphasis', children: [{ type: 'text', value: 'a@' }, strong] };
	const markdown = markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children: [emphasis] })] });

	expect(markdown).toBe('*a\\@__b.co\\@__*\n');
	expect(markdownToHtml(markdown)).not.toContain('<a ');
});

test('markdownToMarkdown writes a byte order mark at the start as a character reference', () => {
	const markdown = markdownToMarkdown('&#xFEFF;+++\n\nsecret\n\n```\n+++\n<img src=x>\n```');

	expect(markdown).toBe('&#xFEFF;+++\n\nsecret\n\n```\n+++\n<img src=x>\n```\n');
	expect(markdownToHtml(markdown)).toContain('<p>secret</p>');
});

test('markdownToMarkdown writes nothing for empty paragraphs in a task item, apart from the one with the checkbox', () => {
	const list = (value: string) => ({
		type: 'list',
		children: [{ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value }] }] }],
	});
	const plugin: Plugin = {
		name: 'lists',
		paragraph(node, ctx) {
			if (ctx.textContent(node) === 'a') {
				ctx.insertAfter(node, [list('b'), { type: 'paragraph', children: [] }, list('c')]);
			}
		},
	};

	// The two lists would read back as one without different bullets.
	expect(markdownToMarkdown('- [ ] a', { plugins: [plugin] })).toBe('* [ ] a\n  * b\n  - c\n');
});

test('markdownToMarkdown writes only the definitions at the start of a task item without blank lines between them', () => {
	// They keep the paragraph after them next to the checkbox.
	const before = '* [x]: /u\n  [y]: /v\n  [ ] a\n';
	const after = '* [ ] a\n\n  [x]: /u\n\n  [y]: /v\n';

	expect(markdownToMarkdown(before)).toBe(before);
	expect(markdownToMarkdown(after)).toBe(after);
});

test('markdownToMarkdown writes list items that start with megabytes of thematic break markers', () => {
	const value = '-'.repeat(10_000_000);
	const plugin: Plugin = {
		name: 'html',
		root(root, ctx) {
			ctx.replace(root.children[0], [
				{ type: 'list', children: [{ type: 'listItem', children: [{ type: 'html', value }] }] },
			]);
		},
	};

	expect(markdownToMarkdown('a', { plugins: [plugin] })).toHaveLength(value.length + 3);
});

test("markdownToMarkdown keeps HTML after a task item's checkbox in the paragraph", () => {
	for (const markdown of ['- [ ] <!-- todo --> Fix *bug*\n- next', '- [ ] <div>a', '- [ ] <script>x']) {
		expect(markdownToHtml(markdownToMarkdown(markdown)), markdown).toBe(markdownToHtml(markdown));
	}

	expect(markdownToMarkdown('- [ ] <!-- todo --> Fix *bug*\n- next')).toBe('* [ ] <!-- todo --> Fix *bug*\n* next\n');
});

test('markdownToMarkdown keeps CRLF in titles in order', () => {
	const markdown = "![i](u 'x&#13;&#10;&#13;&#10;<b>')";

	expect(markdownToMarkdown(markdown)).toBe('![i](u "x&#xD;&#xA;&#xD;&#xA;\\<b>")\n');
	expect(markdownToHtml(markdownToMarkdown(markdown))).toBe(markdownToHtml(markdown));
});

test('markdownToMarkdown escapes every line of a run of block markers, in titles and text', () => {
	const cases = [
		["[r]\n\n[r]: u 'a&#10;+&#10;+ <b>'", '[r]\n\n[r]: u "a\n\\+\n\\+ \\<b>"\n'],
		['[x](u "a&#10;-&#10;-&#10;- <b>")', '[x](u "a\n\\-\n\\-\n\\- \\<b>")\n'],
		['![i](u "&#10;1.&#10;1. <b>")', '![i](u "\n1\\.\n1\\. \\<b>")\n'],
		['a&#10;\\-&#10;\\- b', 'a\n\\-\n\\- b\n'],
	];

	for (const [markdown, output] of cases) {
		expect(markdownToMarkdown(markdown), markdown).toBe(output);
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}
});

test('markdownToMarkdown writes inline code on one line', () => {
	const code = { type: 'inlineCode', value: 'a\n|\n:-:\n|<img src=x>' };
	const markdown = markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children: [code] })] });

	expect(markdown).toBe('`a | :-: |<img src=x>`\n');
	expect(markdownToHtml(markdown)).toBe('<p><code>a | :-: |&lt;img src=x&gt;</code></p>\n');

	const parsed = '`a\n|\n:-:\n|<img src=x>`';

	expect(markdownToHtml(markdownToMarkdown(parsed))).toBe(markdownToHtml(parsed));
});

test('markdownToMarkdown keeps line endings in inline HTML', () => {
	for (const markdown of [
		'a <b\nhref="a\nb"> c\n',
		'a <!-- x\n2. y\n#z\n-->\n',
		'* <i\n  class="x">\n* b\n',
		'> a <?x\n> y?>\n',
		"1. > [*<b\n   > :c='d'\n   > _e>*](u)\n",
		'a <b\nc>\n==\n',
		'[^n]\n\n[^n]: a <b\n    c>\n',
		// Lines that look like block starts but aren't: the end of a comment, seven `#`s, ten digits.
		'a <!-- x\n-->\n',
		'a <b title="\n####### c">\n',
		'a <b title="\n0000000001. c">\n',
	]) {
		expect(markdownToMarkdown(markdown), markdown).toBe(markdown);
	}

	// Without GFM, footnote definitions and table delimiter rows don't start blocks.
	for (const markdown of ['a <b title="\n[^n]: c">\n', 'a <b title="\n|-|\n">\n']) {
		expect(markdownToMarkdown(markdown, { gfm: false }), markdown).toBe(markdown);
		expect(markdownToMarkdown(markdown), markdown).not.toBe(markdown);
	}

	// A line of only `>` would start a block quote.
	const html: Plugin = { name: 'html', html: (node, ctx) => ctx.set(node, 'value', '<b\n>') };

	expect(markdownToMarkdown('a <b>', { plugins: [html] })).toBe('a <b >\n');
});

// Lines that end a paragraph or turn it into something else, and can only be part of inline HTML that a plugin
// made, that came from an HTML comment, or that was indented by four or more columns in the source.
const INTERRUPTING_LINES = ['', ' \t', '# h', '###', '```', '~~~~', '> q', '>', '***', '- - -', ' _ _ _', '- x', '+ x'];

INTERRUPTING_LINES.push('* x', '-', '1. x', '1) x', '23.', '<script>', '<!-- c', '<?p', '<!D', '<![CDATA[', '</div>');
INTERRUPTING_LINES.push('===', '---', '|-|', ':-: | -', '[^n]: f', '   # h', '\t# h', '\t\t- x', '     <pre>');
INTERRUPTING_LINES.push('###### h', '######', '000000001. x', '#\th', '-\tx', '1.\tx');

test.each([
	['a paragraph', 'a <b> &lt;img src=x&gt;'],
	['the start of a paragraph', '<b> &lt;img src=x&gt;'],
	['a block quote', '> a <b> &lt;img src=x&gt;'],
	['a list item', '- a <b> &lt;img src=x&gt;\n- b'],
	['an ordered list item', '1. a <b> &lt;img src=x&gt;\n2. b'],
	['a block quote in a list item', '- > a <b> &lt;img src=x&gt;'],
	['a footnote definition', '[^n]: a <b> &lt;img src=x&gt;\n\n[^n]'],
	['emphasis', 'a *<b> &lt;img src=x&gt;*'],
	['a link', '[a <b> &lt;img src=x&gt;](u)'],
	['a setext heading', 'a <b> &lt;img src=x&gt;\n==='],
	['an ATX heading', '### a <b> &lt;img src=x&gt;'],
	['a table cell', '| a <b> &lt;img src=x&gt; |\n| - |'],
])("a line in inline HTML can't end the paragraph or start a block in %s", (_, markdown) => {
	// At the start of a paragraph, a comment gets `&#x20;` before it.
	const collapse = (html: string) => html.replace(/\s+/g, ' ').replace('<p> ', '<p>');

	for (const line of INTERRUPTING_LINES) {
		for (const value of [`<b title="x\n${line}\n">`, `<!-- x\r\n${line}\r-->`, `<?x\n${line}?>`]) {
			const plugins = [{ name: 'html', html: (node, ctx) => ctx.set(node, 'value', value) } satisfies Plugin];

			for (const options of [{}, { listItemIndent: 'tab' }] as const) {
				const output = markdownToMarkdown(markdown, { ...options, plugins });

				expect(collapse(markdownToHtml(output)), JSON.stringify(output)).toBe(
					collapse(markdownToHtml(markdown, { plugins })),
				);
			}
		}
	}
});

test("markdownToMarkdown writes inline HTML on one line when it doesn't start with < and end with >, or starts with a whole tag", () => {
	const html = (value: string): Plugin => ({ name: 'html', html: (node, ctx) => ctx.set(node, 'value', value) });

	// The last line would start a list item with the text after it, the first lines would be a whole HTML block.
	expect(markdownToMarkdown('a <b>. x', { plugins: [html('<b\n1')] })).toBe('a <b 1. x\n');
	expect(markdownToMarkdown('<b>x', { plugins: [html('\n<b>')] })).toBe('&#x20;<b>x\n');
	// Whitespace before HTML at the start of a paragraph is encoded, as for text: in a list item it would widen the
	// item's content, and four spaces or a tab would make indented code.
	expect(markdownToMarkdown('- <b>x\n\n  y', { plugins: [html(' <b>')] })).toBe('* &#x20;<b>x\n\n  y\n');
	expect(markdownToMarkdown('<b>x', { plugins: [html('\t<b>')] })).toBe('&#x9;<b>x\n');

	const blank = markdownToMarkdown('p', {
		plugins: [replaceWith({ type: 'paragraph', children: [{ type: 'html', value: '   ' }, '\na'] })],
	});

	expect(blank).toBe('&#x20; &#x20;\na\n');
	expect(markdownToHtml(blank)).not.toContain('<br');
	// Blank HTML between line endings doesn't end the paragraph, after which the link would read as a definition.
	expect(markdownToMarkdown('a&#10;<b>&#10;[`]:`t](u)', { plugins: [html('  ')] })).toBe(
		'a\n&#x20;&#x20;\n[`]:`t](u)\n',
	);
	expect(markdownToMarkdown('> <b>x', { plugins: [html('    <b>')] })).toBe('> &#x20;   <b>x\n');
	expect(markdownToMarkdown('<b> &lt;img src=x&gt;', { plugins: [html('<b>\nx</b>')] })).toBe(
		'&#x20;<b>\nx</b> \\<img src=x>\n',
	);
});

test('markdownToMarkdown writes whitespace in footnote labels as character references', () => {
	const markdown = '[^&#x20;<b>]: x\n\nSee [^&#x20;<b>] and [^a&#9;c]\n\n[^a&#9;c]: y';
	const output = markdownToMarkdown(markdown);

	expect(output).toBe('[^&#x20;<b>]: x\n\nSee [^&#x20;<b>] and [^a&#9;c]\n\n[^a&#9;c]: y\n');
	expect(markdownToHtml(output)).not.toContain('<b>');
	expect(markdownToHtml(output).match(/data-footnote-ref/g)).toHaveLength(2);
});

test('markdownToMarkdown escapes a colon after a reference at the start of a line', () => {
	const long = '[^' + 'a'.repeat(999) + ']';

	for (const markdown of [
		'[a]\\: javascript:alert(1)\n\n[a]: https://a.example\n\n[a]',
		'[a]&#58; javascript:alert(1)\n\n[a]: https://a.example\n\n[a]',
		'- [a]\\: evil\n\n[a]: good\n\n[a]',
		'[^a]: good\n\nx\n[^a]\\: hidden text',
		// The longest footnote label, which is too long for other labels.
		...['', 'x\n', '> x\n> '].map((start) => start + long + '\\: hidden text\n\n' + long + ': good'),
	]) {
		const output = markdownToMarkdown(markdown);

		expect(output, markdown).toContain(']\\:');
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}

	// Elsewhere in a line, or after a full or collapsed reference, it can't form a definition.
	expect(markdownToMarkdown('see [a]: x\n\n[a]: /u')).toBe('see [a]: x\n\n[a]: /u\n');
	expect(markdownToMarkdown('[a][a]: x [a][]: y\n\n[a]: /u')).toBe('[a][a]: x [a][]: y\n\n[a]: /u\n');
	expect(markdownToMarkdown('[a][]: y\n\n[a]: /u')).toBe('[a][]: y\n\n[a]: /u\n');
});

test('markdownToMarkdown throws a RangeError when deep nesting would repeat its prefixes on too many lines', () => {
	expect(() => markdownToMarkdown('> '.repeat(5000) + 'a\n' + 'b\n'.repeat(20_000))).toThrow(
		new RangeError('picomark: the output would be too large'),
	);
	// Real documents nest far less.
	expect(markdownToMarkdown('> '.repeat(20) + 'a\n' + 'b\n'.repeat(3200))).toHaveLength(3201 * 42);
});

test('markdownToMarkdown writes deep nesting without overflowing the stack', () => {
	for (const markdown of [
		'- '.repeat(5000) + 'a',
		'1. '.repeat(5000) + 'a',
		'> '.repeat(5000) + 'a',
		'> - '.repeat(2500) + 'a',
		'[^1]: '.repeat(5000) + 'a',
	]) {
		expect(markdownToHtml(markdownToMarkdown(markdown))).toBe(markdownToHtml(markdown));
	}

	expect(markdownToMarkdown('*'.repeat(10_000) + 'a' + '*'.repeat(10_000))).toBe('**a**\n');
	expect(markdownToMarkdown('~~x ' + '*a **b '.repeat(3000) + 'c** d* '.repeat(3000) + 'y~~')).toMatch(
		/^~~x \*a \*\*b (?:a b )+c(?: d c)+\*\* d\* y~~\n$/,
	);
});

test('markdownToMarkdown escapes a less-than sign that would start an email autolink', () => {
	expect(markdownToMarkdown('&lt;$@b.c>')).toBe('\\<$@b.c>\n');
	expect(markdownToMarkdown('&lt;+@b>', { gfm: false })).toBe('\\<+@b>\n');
	expect(markdownToMarkdown('\\\\&lt;$@b.c>')).toBe('\\\\\\<$@b.c>\n');
	expect(markdownToMarkdown('a &lt;3 &lt;33>')).toBe('a <3 <33>\n');

	// Also when the address goes on past the text, or a table cell reads `\|` as `|`.
	for (const markdown of ['\\<$*x*@b.c>', '\\<*x*@b.c>', '\\<$`x`@b.c>', '\\<$~~x~~@b.c>', '\\<1*x*@b.c>']) {
		expect(markdownToHtml(markdownToMarkdown(markdown)), markdown).toBe(markdownToHtml(markdown));
	}

	const table = '| a |\n| - |\n| &lt;$\\|@b.c> |';

	expect(markdownToHtml(markdownToMarkdown(table))).toBe(markdownToHtml(table));
	expect(markdownToHtml(markdownToMarkdown(table))).not.toContain('mailto');
});

test("markdownToMarkdown doesn't start a document with a rule that opens frontmatter", () => {
	const output = markdownToMarkdown('***\n\nsecret\n\n***\n\nvisible', { rule: '-' });

	expect(output).toBe('***\n\nsecret\n\n---\n\nvisible\n');
	expect(markdownToHtml(output)).toContain('<p>secret</p>');
});

test('markdownToMarkdown keeps headings that start with HTML out of an HTML block', () => {
	for (const [markdown, output] of [
		['# <!-- a --> b', '&#x20;<!-- a --> b\n==================\n'],
		['# <div> \\<img src=x>', '&#x20;<div> \\<img src=x>\n========================\n'],
		['# <t> \\<img src=x>', '<t> \\<img src=x>\n================\n'],
		["<i\nclass='x'>a\\\nb\n===", "<i\nclass='x'>a\\\nb\n=\n"],
		['<b>\\\nz\n===', '<b>\\\nz\n=\n'],
	]) {
		expect(markdownToMarkdown(markdown, { setext: true })).toBe(output);
		expect(markdownToHtml(output).replace('<h1> ', '<h1>')).toBe(markdownToHtml(markdown));
	}

	// Also when plugin HTML has spaces before it, which still start an HTML block, in headings and paragraphs.
	const img = { type: 'text', value: ' <img src=x onerror=alert(1)>' };
	const replace = (type: string, children: object[]) =>
		markdownToMarkdown('p', {
			setext: true,
			plugins: [replaceWith(type === 'heading' ? { type, depth: 1, children } : { type, children })],
		});

	for (const children of [
		[{ type: 'html', value: '  <div>' }, img],
		[{ type: 'text', value: 'a\n' }, { type: 'html', value: '  <div>' }, img],
	]) {
		for (const type of ['heading', 'paragraph']) {
			expect(markdownToHtml(replace(type, children))).toContain('&lt;img');
		}
	}

	const item = markdownToMarkdown('- x', {
		setext: true,
		plugins: [replaceWith({ type: 'heading', depth: 1, children: [{ type: 'html', value: ' <b>' }, 'a'] })],
	});

	expect(markdownToHtml(item)).toContain('<h1>');
});

test('markdownToMarkdown leaves out plugin HTML that reads back as an autolink, but keeps text that only ends like one', () => {
	const write = (...children: object[]) =>
		markdownToMarkdown('p', { plugins: [replaceWith({ type: 'paragraph', children: ['a ', ...children] })] });
	const html = (value: string) => ({ type: 'html', value });

	expect(write(html('<http://x.y>'))).toBe('a&#x20;\n');
	expect(write(html('<!--@b.co><img src=x>-->'))).toBe('a&#x20;\n');
	expect(write(html('http://x.y>'))).toBe('a http://x.y>\n');
	expect(write({ type: 'text', value: '<' }, html('http://x.y>'))).toBe('a \\<http://x.y>\n');
	expect(write({ type: 'text', value: '<' }, html('1@b.co>'))).toBe('a \\<1@b.co>\n');
	// Also past empty text, and where a table cell reads `\|` as `|`.
	expect(write({ type: 'text', value: '<' }, { type: 'text', value: '' }, html('b>'))).toBe('a \\<b>\n');
	expect(write({ type: 'text', value: '<' }, html('\\|1@b.co>'))).toBe('a \\<\\|1@b.co>\n');

	const cell = (...children: object[]) =>
		markdownToMarkdown('p', {
			plugins: [
				replaceWith({
					type: 'table',
					children: [{ type: 'tableRow', children: [{ type: 'tableCell', children }] }],
				}),
			],
		});

	expect(cell({ type: 'text', value: '<' }, { type: 'text', value: '|$@b.co>' })).toContain('| \\<\\|$@b.co> |');
});

test('markdownToMarkdown keeps a footnote label with an escaped character reference apart', () => {
	const output = markdownToMarkdown('[^&#38;#x20;]: one\n\n[^&#x20;]: two\n\n[^&#38;#x20;] [^&#x20;]');

	expect(output).toBe('[^&#38;#x20;]: one\n\n[^&#x20;]: two\n\n[^&#38;#x20;] [^&#x20;]\n');
	expect(markdownToHtml(output).match(/<li id=/g)).toHaveLength(2);
});

test("markdownToMarkdown doesn't let link text at the start of a paragraph read as a definition label", () => {
	const code = { type: 'inlineCode', value: ']:' };
	const write = (node: object) =>
		markdownToMarkdown('p\n\n[r]: /r', { plugins: [replaceWith({ type: 'paragraph', children: [node] })] });

	// remark-stringify's empty title can't always stop it, so a leading encoded space does.
	expect(write({ type: 'link', url: '<x>', title: null, children: [code, { type: 'text', value: 't' }] })).toBe(
		'&#x20;[`]:`t](<\\<x\\>>)\n\n[r]: /r\n',
	);
	expect(write({ type: 'link', url: 'u', title: 't', children: [code, { type: 'text', value: 'x\ny' }] })).toBe(
		'&#x20;[`]:`x\ny](u "t")\n\n[r]: /r\n',
	);
	expect(write({ type: 'linkReference', identifier: 'r', label: 'r', referenceType: 'full', children: [code] })).toBe(
		'&#x20;[`]:`][r]\n\n[r]: /r\n',
	);

	// Without it, these would read back as a definition with a `<…>` destination or a `'` title.
	const link = (value: string, ...text: string[]) => ({
		type: 'link',
		url: 'u',
		children: [{ type: 'inlineCode', value }, ...text],
	});
	const quoted = write({ type: 'paragraph', children: [link(']:x', " 'y"), " z'"] });

	expect(quoted).toBe("&#x20;[`]:x` 'y](u) z'\n\n[r]: /r\n");
	expect(markdownToHtml(quoted)).toContain('<a href="u"><code>]:x</code> \'y</a> z\'');

	const enclosed = write({ type: 'paragraph', children: [link(']:<'), ' a>'] });

	expect(enclosed).toBe('&#x20;[`]:<`](u) a>\n\n[r]: /r\n');
	expect(markdownToHtml(enclosed)).toContain('<a href="u"><code>]:&lt;</code></a> a&gt;');
});

test('markdownToMarkdown keeps raw HTML in an empty nested item stable with tab indents', () => {
	const markdown = '- + *\n\n  <pre>\n   x\n  </pre>\n';

	for (const listItemIndent of ['tab', 'mixed'] as const) {
		const output = markdownToMarkdown(markdown, { listItemIndent });

		expect(markdownToHtml(output), listItemIndent).toBe(markdownToHtml(markdown));
		expect(markdownToMarkdown(output, { listItemIndent }), listItemIndent).toBe(output);
	}
});

test("markdownToMarkdown starts an item's content on the next line when its first line would read as a thematic break", () => {
	for (const [markdown, options, output] of [
		['+ a\n\n- ***\n\n  b\n', { bullet: '+' }, '+ a\n\n*\n  ***\n\n  b\n'],
		['* a\n\n- ***\n', { rule: '-' }, '* a\n\n-\n  ---\n'],
		['+ a\n\n* - +\n\n  b\n', {}, '* a\n\n-\n  - -\n\n  b\n'],
	] as const) {
		expect(markdownToMarkdown(markdown, options), markdown).toBe(output);
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}
});

test('markdownToMarkdown writes a label of only whitespace with character references', () => {
	for (const markdown of ['[&#10;]:~~~<$@b.c>', '[&#x20;]:http://a.co\n\n[x][&#x20;]']) {
		const output = markdownToMarkdown(markdown);

		expect(output, markdown).toContain('&#');
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}
});

test('markdownToMarkdown writes a source label with a line ending on one line', () => {
	for (const markdown of [
		'[k][a\n<img src=x>]\n---\n\n[a <img src=x>]: /u',
		'[k][a\n<http://evil.example>]\n---\n\n[a <http://evil.example>]: /u',
		'[k][&#97;\n\tb]\n---\n\n[&#97; b]: /u\n\n[a b]: /v',
	]) {
		const output = markdownToMarkdown(markdown);

		expect(output.split('\n')[0], markdown).toMatch(/^## \[k\]\[[^\n]*\]$/);
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}
});

test('markdownToMarkdown collapses a shortcut reference before a bracket', () => {
	const references = [
		{ type: 'imageReference', identifier: 'x', label: 'x', referenceType: 'shortcut', alt: 'x' },
		{
			type: 'linkReference',
			identifier: 'y',
			label: 'y',
			referenceType: 'shortcut',
			children: [{ type: 'text', value: 'y' }],
		},
	];
	const output = markdownToMarkdown('p\n\n[x]: /x\n[y]: /y', {
		plugins: [replaceWith({ type: 'paragraph', children: references })],
	});

	expect(output).toBe('![x][][y]\n\n[x]: /x\n\n[y]: /y\n');
});

test('markdownToMarkdown keeps a definition whose label starts with ^ from reading as a footnote', () => {
	for (const markdown of ['[a]: /u\r    [^a]: n', '[a]: /u\n    [^a]: n\n\n[x][^a] [^a][]\n\n[^a]: foot']) {
		const output = markdownToMarkdown(markdown);

		expect(output, markdown).toContain('[ ^a]: n');
		expect(markdownToHtml(output), markdown).toBe(markdownToHtml(markdown));
	}
});

test.each([
	[
		'a tag alone in a tight item, before code',
		'- <i\n  class="x">\n  ```\n  <img src=x>\n  ```',
		{},
		'* <i\n  class="x">\n  ```\n  <img src=x>\n  ```\n',
	],
	[
		'a tag alone in a tight item, before a quote',
		'- <i\n  class="x">\n  > &lt;img src=x&gt;',
		{},
		'* <i\n  class="x">\n  > \\<img src=x>\n',
	],
	[
		'a definition after a footnote definition in a quote in a tight item',
		'- > [^b]: a\n  >\n  [a]: /u "<img src=x>"\n\n[^b]',
		{},
		'* > [^b]: a\n  >\n  [a]: /u "\\<img src=x>"\n\n[^b]\n',
	],
	[
		'an indented HTML block after a list',
		' - a\n  <?x?>\n    <img src=x>',
		{},
		'* a\n\n<?x?>\n\n```\n<img src=x>\n```\n',
	],
	['an indented HTML block in a list item', '-\t<!--\n  <v>', {}, '* <!--\n\n<v>\n'],
	[
		'code with an info string starting with ~ in tilde fences',
		'```~\n```\n~~~\n<img src=x>',
		{ fence: '~' as const },
		'~~~&#x7E;\n~~~\n\n~~~\n<img src=x>\n~~~\n',
	],
	[
		'a source label with | in a table cell',
		'| a | b |\n| - | - |\n| [x][p\\|q] | c |\n\n[p|q]: /u\n[x]: /other',
		{},
		'| a         | b |\n| --------- | - |\n| [x][p\\|q] | c |\n\n[p|q]: /u\n\n[x]: /other\n',
	],
])('markdownToMarkdown keeps the structure: %s', (_, markdown, options, output) => {
	expect(markdownToMarkdown(markdown, options)).toBe(output);
	expect(markdownToHtml(output)).not.toContain('<img');
});

test('markdownToMarkdown writes no spaces or tabs before an HTML block', () => {
	expect(markdownToMarkdown('> a\n>\n>    <div>\n> b')).toBe('> a\n>\n> <div>\n> b\n');
	expect(markdownToMarkdown('a\n\n  <!-- x -->')).toBe('a\n\n<!-- x -->\n');

	// From plugins: spaces or a tab could make code, and after a list item's or footnote's marker they would move the
	// lines after the first out of it. Blank HTML in between is left out, so the block still follows the list.
	const html = (value: string) => ({ type: 'html', value });
	const replaceText = (text: string, nodes: object[]): Plugin => ({
		name: 'replace',
		paragraph(node, ctx) {
			if (ctx.textContent(node) !== text) {
				return;
			}

			for (const inserted of nodes.slice(0, -1)) {
				ctx.insertBefore(node, inserted as never);
			}

			ctx.replace(node, nodes.at(-1) as never);
		},
	});

	for (const [markdown, text, nodes, output] of [
		['x', 'x', [html('    <div>')], '<div>\n'],
		['x', 'x', [html('\t<div>')], '<div>\n'],
		['x', 'x', [html(' \t<div>')], '<div>\n'],
		['- x', 'x', [html('   <div>\nb')], '* <div>\n  b\n'],
		['x[^a]\n\n[^a]: y', 'y', [html('   <div>\nb')], 'x[^a]\n\n[^a]: <div>\n    b\n'],
		['- a\n\n  b', 'b', [html('   <div>')], '* a\n\n  <div>\n'],
		['- a\n\nb', 'b', [html(''), html('  <div>')], '* a\n\n<div>\n'],
		['- a\n\nb', 'b', [html('  '), html('  <div>')], '* a\n\n<div>\n'],
		['- a\n\nb', 'b', [html('\n'), html('  <!-- hi -->')], '* a\n\n<!-- hi -->\n'],
		['- a\n\nb', 'b', [html('\r\n'), html('  <!-- hi -->')], '* a\n\n<!-- hi -->\n'],
		['- a\n\nb', 'b', [html('\r'), html('  <!-- hi -->')], '* a\n\n<!-- hi -->\n'],
	] as const) {
		const written = markdownToMarkdown(markdown, { plugins: [replaceText(text, [...nodes])] });

		expect(written, JSON.stringify(nodes)).toBe(output);

		// The block stays where the plugin put it.
		if (markdown === '- a\n\nb') {
			expect(markdownToMdast(written).children.at(-1)?.type, JSON.stringify(nodes)).toBe('html');
		}
	}
});

test('markdownToMarkdown leaves out blank HTML and empty paragraphs from plugins, which would end a list item after its bullet', () => {
	const html = (value: string) => ({ type: 'html', value });
	const paragraph = (value: string) => ({ type: 'paragraph', children: [{ type: 'text', value }] });
	const item = (...children: object[]) => ({ type: 'listItem', spread: false, children });
	const list = (ordered: boolean, ...children: object[]) => ({ type: 'list', ordered, spread: false, children });
	const xz = (ordered: boolean, blank: string) =>
		list(ordered, item(html(blank), paragraph('x')), item(paragraph('z')));
	const ul = '<ul>\n<li>x</li>\n<li>z</li>\n</ul>\n';

	for (const [node, options, output, rendered] of [
		[xz(false, ''), {}, '* x\n* z\n', ul],
		[xz(true, ' \r\n'), {}, '1. x\n2. z\n', '<ol>\n<li>x</li>\n<li>z</li>\n</ol>\n'],
		[
			list(false, item(paragraph('a'), xz(false, ''))),
			{},
			'* a\n  * x\n  * z\n',
			`<ul>\n<li>a\n${ul}</li>\n</ul>\n`,
		],
		[xz(false, '\t'), { listItemIndent: 'tab' }, '*   x\n*   z\n', ul],
		[
			{
				type: 'blockquote',
				children: [list(false, item(paragraph('a'))), html(''), list(false, item(paragraph('b')))],
			},
			{},
			'> * a\n>\n> - b\n',
			'<blockquote>\n<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>\n</blockquote>\n',
		],
		[
			list(false, item(paragraph('a')), html(''), item(paragraph('b'))),
			{},
			'* a\n* b\n',
			'<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n',
		],
		[list(false, html('')), {}, '', ''],
		// Blank HTML in phrasing stays, and a block that loses its blank lines doesn't loosen the list.
		[
			list(false, { type: 'text', value: 'a' }, html(' '), { type: 'text', value: 'b' }),
			{},
			'* a b\n',
			'<ul>\n<li>a b</li>\n</ul>\n',
		],
		[
			list(false, item(html('\n<!-- ok -->'), paragraph('x')), item(paragraph('z'))),
			{},
			'* <!-- ok -->\n  x\n* z\n',
			'<ul>\n<li>\n<!-- ok -->\nx</li>\n<li>z</li>\n</ul>\n',
		],
		// Without GFM, a task item's empty paragraph has no checkbox to write.
		[
			list(false, { ...item(paragraph(''), paragraph('x')), checked: true }, item(paragraph('z'))),
			{ gfm: false },
			'* x\n* z\n',
			ul,
		],
		// The text after the item stays escaped text instead of turning into an HTML block.
		...[
			[item(html(''), html('<div>')), {}],
			[item(html(' \n \n<div>')), {}],
			[item(html('\r\r<div>')), {}],
			[{ ...item(paragraph(''), html('<div>')), checked: true }, { gfm: false }],
		].map(
			([first, itemOptions]) =>
				[
					list(false, first, item(paragraph('<img src=x onerror=alert(1)>'))),
					itemOptions,
					'* <div>\n* \\<img src=x onerror=alert(1)>\n',
					'<ul>\n<li>\n<div>\n</li>\n<li>&lt;img src=x onerror=alert(1)&gt;</li>\n</ul>\n',
				] as const,
		),
	] as const) {
		const written = markdownToMarkdown('p', { ...options, plugins: [replaceWith(node)] });

		expect(written).toBe(output);
		expect(markdownToHtml(written, { allowDangerousHtml: true })).toBe(rendered);
	}
});

test('markdownToMarkdown keeps escaped text after plugin HTML from turning into HTML', () => {
	const text = (value: string) => ({ type: 'text', value });
	const html = (value: string) => ({ type: 'html', value });
	const paragraph = (...children: object[]) => ({ type: 'paragraph', children });
	const item = (...children: object[]) => ({ type: 'listItem', spread: false, children });
	const list = (...children: object[]) => ({ type: 'list', ordered: false, spread: false, children });

	for (const [node, output] of [
		// Text that would start a list item with HTML that starts with whitespace.
		[paragraph(text('-'), html(' <div>'), text('<img src=x>')), '\\- <div>\\<img src=x>\n'],
		[paragraph(text('a\n1.'), html('\t<div>'), text('<img src=x>')), 'a\n1\\.\t<div>\\<img src=x>\n'],
		// Empty HTML after a tag alone in a tight item.
		[
			list(item(paragraph(html('<b>'), html('')), list(item(paragraph(text('<img src=x>')))))),
			'* &#x20;<b>\n  * \\<img src=x>\n',
		],
		// Empty text before one.
		[
			list(item(paragraph(text(''), html('<br>')), list(item(paragraph(text('<img src=x>')))))),
			'* &#x20;<br>\n  * \\<img src=x>\n',
		],
		// Blank HTML after one.
		...[' ', '\n'].map(
			(blank) =>
				[
					list(item(paragraph(html('<br>'), html(blank)), list(item(paragraph(text('<img src=x>')))))),
					'* <br>&#x20;\n  * \\<img src=x>\n',
				] as const,
		),
	] as const) {
		const written = markdownToMarkdown('p', { plugins: [replaceWith(node)] });

		expect(written).toBe(output);
		expect(markdownToHtml(written)).not.toContain('<img');
	}
});

test('markdownToMarkdown keeps a CR at the end of frontmatter', () => {
	for (const markdown of ['---\n\r\r---\nx', '---\na\r\r---\nx']) {
		const output = markdownToMarkdown(markdown);

		expect(markdownToMdast(output).children[0], markdown).toMatchObject({
			value: markdownToMdast(markdown).children[0].value,
		});
	}
});

test.each<[string, MarkdownToMarkdownOptions]>([
	['[\\^b c]: /u\n\n[^b c]: /v\n\n[\\^b c] [^b c]', {}],
	['[\\^b]: /u\n\n[\\^b] [^b]\n\n[^b]: n', { gfm: false }],
	['[\\^b]: /u\n[&#x5E;b]: /w\n\n[\\^b] [^b] [&#x5E;b]\n\n[^b]: n', { gfm: false }],
	['[a]: /u\n    [^b]: /v\n\n[x][^b] [\\^b]\n\n[\\^b]: /w', {}],
])('markdownToMarkdown keeps labels starting with ^ apart: %j', (markdown, options) => {
	const output = markdownToMarkdown(markdown, options);

	expect(markdownToHtml(output, options)).toBe(markdownToHtml(markdown, options));
	expect(markdownToHtml(output)).toBe(markdownToHtml(markdown, options));
});

test.each([
	['an unclosed HTML block at the end of a list item', '-\t<!--\n  <v>', '* <!--\n\n<v>\n'],
	['an unclosed HTML block that keeps a blank line at the end of a list item', '* <!--\n\nb', '* <!--\n\nb\n'],
	['a paragraph after a block quote in a tight item', '> - > a\n>   >\n>   b', '> * > a\n>   >\n>   b\n'],
	['a tab from a character reference in a table cell', '&#9;\n|-|', '| &#x9; |\n| ----- |\n'],
	[
		'spaces from character references at the edges of a table cell',
		'| &#x20;\\ |\n|-|',
		'| &#x20;\\\\ |\n| -------- |\n',
	],
	['a control character after strong text', '**http://a.co**\u000B', '**<http://a.co>**&#xB;\n'],
	['a control character before strong text', '\u000B**~~~~**', '&#xB;**\\~\\~\\~\\~**\n'],
	['a list that starts with a rule after two other lists', '+ a\n\n* b\n\n- ***', '* a\n\n- b\n\n*\n  ***\n'],
	['a nested list that starts with a rule after two other lists', '+ a\n\n* b\n\n- - ***', '* a\n\n- b\n\n* - ***\n'],
])('markdownToMarkdown writes Markdown that a second pass keeps: %s', (_, markdown, output) => {
	expect(markdownToMarkdown(markdown)).toBe(output);
	expect(markdownToMarkdown(output)).toBe(output);
});

test('markdownToMarkdown separates all items of a tight list if HTML from a plugin needs a blank line after it', () => {
	const plugin: Plugin = {
		name: 'x',
		paragraph(node, ctx) {
			if (ctx.textContent(node) === 'b') {
				ctx.replace(node, { type: 'html', value: '<i>b</i>' });
			}
		},
	};
	const output = markdownToMarkdown('- a\n- b\n- c', { plugins: [plugin] });

	expect(output).toBe('* a\n\n* <i>b</i>\n\n* c\n');
	expect(markdownToMarkdown(output)).toBe(output);
});

test('markdownToMarkdown keeps labels with | and backslashes in table cells', () => {
	const markdown = '| [x][a\\\\\\|b] [x][a\\|b] |\n| - |\n\n[a|b]: /u\n\n[a\\\\|b]: /w';

	expect(markdownToHtml(markdownToMarkdown(markdown))).toBe(markdownToHtml(markdown));
	expect(markdownToHtml(markdown)).toContain('<a href="/w">x</a> <a href="/u">x</a>');
});

test.each(['html', 'raw'] as const)('a backslash at the end of `%s` from a plugin escapes no cell border', (type) => {
	const plugin: Plugin = { name: 'x', inlineCode: (node, ctx) => ctx.replace(node, { type, value: '<b>\\' }) };
	const options = { plugins: [plugin], tableCellPadding: false, tablePipeAlign: false };

	expect(markdownToMarkdown('| `x` | b |\n| - | - |', options)).toBe('|<b>\\ |b|\n|-|-|\n');
});

test('markdownToMarkdown writes a link with | in a table cell as a resource link, not an autolink', () => {
	const markdown = '| a |\n| - |\n| <http://x.co/a\\|b> |';
	const output = markdownToMarkdown(markdown);

	expect(output).toContain('| [http://x.co/a\\|b](http://x.co/a\\|b) |');
	expect(markdownToHtml(output)).toBe(markdownToHtml(markdown));
});

const IMG = '<img src=x>';

test.each([
	['an email address like a declaration', `a\n[!a@b.c](mailto:!a@b.c)\`${IMG}\``, '\n&#x20;<!a@b.c>'],
	['an email address like an instruction', `[?@b.c](mailto:?@b.c)\`${IMG}\``, '&#x20;<?@b.c>'],
	['image text like a footnote call', `[^a]: x\n\n![\\^a](/u "${IMG}")`, '![\\^a](/u'],
	['image reference text like a footnote call', `[^a]: x\n\n[b${IMG}]: /u\n\n![\\^a][b${IMG}]`, '![\\^a][b'],
])('markdownToMarkdown keeps safe content from reading back as HTML: %s', (_, markdown, written) => {
	const output = markdownToMarkdown(markdown);

	expect(output).toContain(written);
	expect(markdownToHtml(output).replace(' <a', '<a')).toBe(markdownToHtml(markdown));
});

test('markdownToMarkdown writes `<!---->` for definitions whose label gets too long with a space, and their references as text', () => {
	const label = '^' + '<img/src=x>'.padEnd(998, 'a');
	const output = markdownToMarkdown(`[${label}]: /u\n\n[x][${label}]`, { gfm: false });

	expect(output).toBe(`<!---->\n\n\\[x]\\[${label.replace('<', '\\<')}]\n`);
	expect(markdownToHtml(output, { gfm: false })).not.toContain('<img');
	expect(markdownToMarkdown(`[x]: /1\n    [${label}]: /2`)).toBe('[x]: /1\n\n<!---->\n');
});

test('markdownToMarkdown writes no definitions from plugins that read back as text', () => {
	for (const identifier of ['', 'a]' + IMG, 'a\\', IMG.padEnd(1000, 'a')]) {
		const definition = { type: 'definition', identifier, url: '/u', title: IMG };

		expect(markdownToMarkdown('p', { plugins: [replaceWith(definition)] })).toBe('<!---->\n');
	}

	for (const identifier of ['', 'a ' + IMG, IMG.padEnd(1000, 'a')]) {
		const note = { type: 'footnoteDefinition', identifier, children: [{ type: 'paragraph', children: ['n'] }] };

		expect(() => markdownToMarkdown('p', { plugins: [replaceWith(note)] })).toThrow(
			"picomark: can't write a footnote label that is empty, too long or has spaces",
		);
	}
});

test('markdownToMarkdown throws on frontmatter that plugins leave anywhere but first', () => {
	const insert = (position: 'insertBefore' | 'insertAfter'): Plugin => ({
		name: 'insert',
		heading: (node, ctx) => ctx[position](node, { type: 'yaml', value: IMG }),
	});
	const remove: Plugin = { name: 'remove', heading: (node, ctx) => ctx.remove(node) };

	expect(markdownToMarkdown('# a', { plugins: [insert('insertBefore')] })).toBe(`---\n${IMG}\n---\n\n# a\n`);
	// The position counts after all plugins have run.
	expect(markdownToMarkdown('# a', { plugins: [insert('insertAfter'), remove] })).toBe(`---\n${IMG}\n---\n`);

	for (const markdown of ['a\n\n# b', '> # a']) {
		expect(() => markdownToMarkdown(markdown, { plugins: [insert('insertBefore')] })).toThrow(
			`picomark: can't write this "yaml" node, as it isn't the first node`,
		);
	}
});

test('markdownToMarkdown encodes the start of a paragraph before plugin HTML that other nodes can complete to a tag', () => {
	const html = (value: string) => ({ type: 'html', value });
	const code = { type: 'inlineCode', value: 'x' };

	for (const [children, start] of [
		[[html('<a title="'), code, '">\n'], '&#x20;<a title="`x`">\n'],
		[[html('<a title='), { type: 'emphasis', children: ['x'] }, '>\n'], '&#x20;<a title=*x*>\n'],
		// Encoded line endings don't end the line.
		[[html('<a title="'), '\n\n">\n'], '&#x20;<a title="&#xA;&#xA;">\n'],
		// This can't become only a tag.
		[[html('<kbd title="a>b">x</kbd>'), code, '\n'], '<kbd title="a>b">x</kbd>`x`\n'],
	] as const) {
		const paragraph = { type: 'paragraph', children: [...children, { type: 'inlineCode', value: IMG }] };
		const output = markdownToMarkdown('p', { plugins: [replaceWith(paragraph)] });

		expect(output).toBe(`${start}\`${IMG}\`\n`);
		expect(markdownToHtml(output, { allowDangerousHtml: true })).not.toContain('<img');
	}
});

test('markdownToMarkdown keeps the text in attributes of inline HTML that a plugin unwraps', () => {
	const unwrap: Plugin = { name: 'unwrap', paragraph: (node, ctx) => ctx.replace(node, [...node.children]) };

	for (const markdown of ["> <b c='\n===\n<img src=x>'>y", "<b c='\n    > <script>'>"]) {
		const output = markdownToMarkdown(markdown, { plugins: [unwrap] });

		expect(markdownToHtml(output, { allowDangerousHtml: true }), markdown).toMatch(/<p> ?<b c='[^']*'>/);
	}
});

test('markdownToMarkdown writes no CR between other characters of text, and escapes email autolinks in descriptions', () => {
	expect(markdownToMarkdown('a&#13;b')).toBe('a&#xD;b\n');
	expect(markdownToMarkdown('**a&#13;**')).toBe('**a**\n');
	expect(markdownToMarkdown('[a]: b "x&#13;&#13;y"\n\n[a]')).toBe('[a]: b "x&#xD;&#xD;y"\n\n[a]\n');
	expect(markdownToMarkdown('![&lt;1@b.c&gt;](x) ![*&#32;a*](u)')).toBe('![\\<1@b.c>](x) ![ a](u)\n');
});

test.each([
	['a&#13;', 'a&#xD;\n'],
	['# a&#13;', 'a&#xD;\n======\n'],
	['* a&#13;', '* a&#xD;\n'],
	['a&#13;\nb', 'a&#xD;\nb\n'],
])('markdownToMarkdown encodes a CR at the end of a block or before a soft break: %j', (markdown, output) => {
	expect(markdownToMarkdown(markdown)).toBe(output);
	expect(markdownToMarkdown(output)).toBe(output);
});

test('markdownToMarkdown keeps content from reading back as other markup next to what comes before it', () => {
	const unwrap = (node: NodeView, ctx: Context) => ctx.replace(node, [...node.children]);
	const remove = (node: NodeView, ctx: Context) => ctx.remove(node);
	const plugin = (visitors: Omit<Plugin, 'name'>) => ({ plugins: [{ name: 'plugin', ...visitors }] });
	const title = `[a](u "x'\n  y \\${IMG}")`;
	const code = `<!-- x --> \`${IMG}\``;

	for (const [markdown, options, output] of [
		// The title of the definition before it.
		[`- [c]: u\n  &#39;${title}`, {}, `* [c]: u\n  \\'${title}\n`],
		[`- [c]: u\n  &#39;${title}\n  ===`, { setext: true }, `* [c]: u\n  \\'${title}\n  ${'='.repeat(16)}\n`],
		['- [c]: u\n  &#34;x"', {}, '* [c]: u\n  \\"x"\n'],
		['- [c]: u\n  &#40;x)', {}, '* [c]: u\n  \\(x)\n'],
		['- [c]: u\n  *(x)*', {}, '* [c]: u\n  *(x)*\n'],
		['- [c]: u "t"\n  (x)\n- [d]: u\n  # (x)', {}, '* [c]: u "t"\n  (x)\n* [d]: u\n  # (x)\n'],
		// Text next to text.
		[`*1*. ${code}`, plugin({ emphasis: unwrap }), `1\\. ${code}\n`],
		[`[1](u)) ${code}`, plugin({ link: unwrap }), `1\\) ${code}\n`],
		['ww*w.evil.example*', plugin({ emphasis: unwrap }), 'www\\.evil.example\n'],
		// Indented code, in an item indented further than its content.
		[
			`* a\n\n\n+ ***\n    <!--\n  ${IMG}\n  -->`,
			{ rule: '-', listItemIndent: 'tab' },
			`*   a\n\n-\n    ---\n    <!--\n    ${IMG}\n    -->\n`,
		],
		[
			`x[^f]\n\n-     c\n\n  [^f]: a\n\n         <!--\n      ${IMG}\n      -->`,
			{ listItemIndent: 'tab' },
			`x[^f]\n\n*   \`\`\`\n    c\n    \`\`\`\n\n    [^f]: a\n\n        <!--\n        ${IMG}\n        -->\n`,
		],
		// An HTML block that only the end of its container ended.
		...['<!--', '<script>', '<?', '<![CDATA['].map(
			(start) => [`> ${start}\n\n\`${IMG}\``, plugin({ blockquote: unwrap }), `\`${IMG}\`\n`] as const,
		),
		// The paragraph that a table without rows reads back as.
		[
			`- > | a |\n  > | - |\n  >\n  [c]: u "${IMG}"`,
			plugin({ tableRow: remove }),
			`* > |  |\n  >\n  [c]: u "\\${IMG}"\n`,
		],
		// A paragraph, where the block isn't a tag. A comment is still one in a paragraph.
		...[`\n\n<div =a title='${IMG}'>`, '<!-- c -->'].map(
			(html) =>
				[
					`<x-bad>\n\n${html.trim()}`,
					plugin({ html: (node, ctx) => node.value === '<x-bad>' && ctx.replace(node, node.value) }),
					`\\<x-bad>${html}\n`,
				] as const,
		),
		// An email autolink, in references without a definition.
		['[x][<$@b.c>]\n\n[<$@b.c>]: /u', plugin({ definition: remove }), '\\[x]\\[\\<$@b.c>]\n'],
		['![\\<$@b.c>][x]\n\n[x]: /u', plugin({ definition: remove }), '!\\[\\<$@b.c>]\\[x]\n'],
		['[^<$@b.c>]\n\n[^<$@b.c>]: n', plugin({ footnoteDefinition: remove }), '\\[^\\<$@b.c>]\n'],
	] as const) {
		expect(markdownToMarkdown(markdown, options), markdown).toBe(output);
	}
});

test('markdownToMarkdown writes no autolinks with a scheme over 32 characters', () => {
	const url = 'a'.repeat(32) + ':x';

	expect(markdownToMarkdown(`[${url}](${url})`)).toBe(`<${url}>\n`);
	expect(markdownToMarkdown(`[a${url}](a${url})`)).toBe(`[a${url}](a${url})\n`);
});

test('markdownToMarkdown throws on frontmatter from plugins that holds its closing fence', () => {
	const set = (value: string): Plugin => ({ name: 'set', yaml: (node, ctx) => ctx.set(node, 'value', value) });

	for (const value of ['---', 'a\n---\nb', 'a\r--- \t\rb']) {
		expect(() => markdownToMarkdown('---\na\n---', { plugins: [set(value)] })).toThrow(
			'"yaml" node, as its value contains a closing fence line',
		);
		expect(() =>
			markdownToMarkdown('p', { plugins: [replaceWith({ type: 'toml', value: value.replace('---', '+++') })] }),
		).toThrow('"toml" node, as its value contains a closing fence line');
	}

	const inside = 'a ---\n ---\n----\n--- b\n+++';

	expect(markdownToMarkdown('---\na\n---', { plugins: [set(inside)] })).toBe(`---\n${inside}\n---\n`);
});

test('markdownToMarkdown writes stray and edge-case inserted content safely', () => {
	const html = (value: string) => ({ type: 'html', value });
	const p = (...children: unknown[]) => ({ type: 'paragraph', children });
	const em = (...children: unknown[]) => ({ type: 'emphasis', children });
	const strong = (...children: unknown[]) => ({ type: 'strong', children });
	const code = (value: string) => ({ type: 'inlineCode', value });
	const link = (...children: unknown[]) => ({ type: 'link', url: '/u', children });
	const ref = (...children: unknown[]) => ({
		type: 'linkReference',
		identifier: 'r',
		referenceType: 'full',
		children,
	});
	const cell = (...children: unknown[]) => ({ type: 'tableCell', children });
	const table = (...children: unknown[]) => ({ type: 'table', children: [{ type: 'tableRow', children }] });
	const item = (...children: unknown[]) => ({
		type: 'list',
		spread: false,
		children: [{ type: 'listItem', spread: false, children }],
	});
	const note = (...children: unknown[]) => ({ type: 'footnoteDefinition', identifier: 'a', children });
	const lineBreak = { type: 'break' };

	for (const [node, output] of [
		// Text and HTML that would read back as an email autolink.
		[p('<$@b', html('.c>')), '\\<$@b.c>'],
		[p('<$@b', html('1.co>')), '\\<$@b1.co>'],
		[table(cell(html('<\\|@b.c>'))), '|   |\n| - |'],
		[[html('<div>  \n'), p('x')], '<div>  \n\nx'],
		[[html('<div>\t\r\n'), p('x')], '<div>\t\n\nx'],
		[p(ref('a ', link('b'))), '[a b][r]'],
		// HTML that a paragraph would continue in a tight item.
		[item(html('<div>'), p('a')), '* <div>\n\n  a'],
		[item(html('<i>'), p('a')), '* <i>\n\n  a'],
		[item({ type: 'blockquote', children: [html('<div>\r\ry')] }, p('a')), '* > <div>\r  >\r  > y\n  >\n  a'],
		[item({ type: 'blockquote', children: [html('<div>\n  \ny')] }, p('a')), '* > <div>\n  >   \n  > y\n  >\n  a'],
		// HTML that would continue a paragraph in a tight item, and code that HTML would swallow.
		[item(p('a'), html('<i>')), '* a\n\n  <i>'],
		[item(p('a'), html('foo')), '* a\n\n  foo'],
		[item(html('<div>'), { type: 'code', value: '<script>' }), '* <div>\n\n  ```\n  <script>\n  ```'],
		[{ type: 'code', value: '``\n````' }, '`````\n``\n````\n`````'],
		// Stray and block content in phrasing, and phrasing in blocks.
		[note('a', 'b'), '[^a]: ab'],
		[note(cell('x'), cell('y')), '[^a]: x\n\n    y'],
		[[cell('a'), cell('b')], 'a\n\nb'],
		[table(cell(em('a', p('b'), 'c'))), '| *a<br>b<br>c* |\n| ------------- |'],
		[p(strong('a b', p('c'), 'd')), '**a b c d**'],
		[p(strong('a', p('b'), '', 'c')), '**a b c**'],
		[p(strong(' a', p('b'), 'c')), '**a b c**'],
		[p(strong('a', p('b'), 'c ')), '**a b c**'],
		[p(strong(code('a '), p('b'))), '**`a ` b**'],
		[p(link('a', p())), '[a](/u)'],
		// Whitespace and breaks at the edges of spans.
		[p(em('a', code('b '))), '*a`b `*'],
		[p('x', em('a', lineBreak, ' '), 'y'), 'x*a*\\\n&#x20;y'],
		[p(link('a', lineBreak)), '[a\\\n](/u)'],
		[p(ref(em('a '))), '[*a* ][r]'],
		[p('a', em('b '), code(' c')), 'a*b* ` c`'],
	] as const) {
		const written = markdownToMarkdown('p\n\n[r]: /u', { plugins: [replaceWith(node)] });

		expect(written, JSON.stringify(node)).toBe(output + '\n\n[r]: /u\n');
	}
});

test.each<[string, MarkdownToMarkdownOptions, string]>([
	['- a\n  ***', {}, '* a\n  ***\n'],
	['- a\n  <div>', {}, '* a\n  <div>\n'],
	['- a\n  - b', { rule: '-' }, '* a\n  * b\n'],
	['- # h\n  ***\n- c', { rule: '-' }, '* # h\n  ---\n* c\n'],
	['- # h\n  2. b\n- c', {}, '* # h\n  2. b\n* c\n'],
	['- ```\n  a\n  ```\n  b', {}, '* ```\n  a\n  ```\n  b\n'],
	['- a\n  | : | - |\n  | --- | --- |', {}, '* a\n  | : | - |\n  | - | - |\n'],
	['- a\n  > ***', {}, '* a\n  > ***\n'],
	['[a]: /x\n\n(b)', { tightDefinitions: true }, '[a]: /x\n\n(b)\n'],
	['- [a]: /b\n  [x] c\n\n  d', {}, '* [a]: /b\n  [x] c\n\n  d\n'],
	['1. foo\n2. bar\n3) baz', { bulletOrdered: ')' }, '1) foo\n2) bar\n\n3. baz\n'],
	['- >', {}, '* >\n'],
	['\\+++\na\n+++', { gfm: false }, '\\+++\na\n\\+++\n'],
	['[a](a\\\\)', {}, '[a](a\\\\)\n'],
	['[a](<a b\\\\>)', {}, '[a](<a b\\\\>)\n'],
	['![a\\\\](b)', {}, '![a\\\\](b)\n'],
	['[a](<> "t")', {}, '[a](<> "t")\n'],
	['[*http://a.b*](http://a.b)', {}, '[*http://a.b*](http://a.b)\n'],
	['| a&#32; |\n| - |', {}, '| a&#x20; |\n| ------- |\n'],
	['| *a* |\n| - |', { tableCellPadding: true }, '| *a* |\n| --- |\n'],
	['---\n---\n', {}, '---\n---\n'],
])('markdownToMarkdown writes %j so that it reads back the same', (markdown, options, output) => {
	expect(markdownToMarkdown(markdown, options)).toBe(output);
	expect(markdownToHtml(output, { gfm: options.gfm })).toBe(markdownToHtml(markdown, { gfm: options.gfm }));
});

test('markdownToMarkdown escapes text after a definition in a list item', () => {
	expect(markdownToMarkdown('- [a]: /u\n  b\\\\*\n- c')).toBe('* [a]: /u\n  b\\\\\\*\n* c\n');
});

// `safe` first tests the input alone for characters that could need an escape.
test.each(['\n', '\n ', '\r\t', 'a\r', 'a\n '])('block syntax after %j gets an escape', (before) => {
	const unsafe = new Unsafe(true, true);
	const escaped = ['# a', '> a', '- a', '+ a', '1. a', '1) a', '=', '~~~'].map((value) =>
		unsafe.safe(PHRASING, value, before, '\n'),
	);

	expect(escaped).toStrictEqual(['\\# a', '\\> a', '\\- a', '\\+ a', '1\\. a', '1\\) a', '\\=', '\\~\\~\\~']);
	expect(unsafe.safe(PHRASING, 'a - b. c', before, '\n')).toBe('a - b. c');
});
