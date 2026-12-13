import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { expect, test } from 'vitest';
import { frontmatter, markdownToHast, markdownToHtml, markdownToMdast } from '@picomark/node';
import picomarkParse from '@picomark/node/compat';
import { plain, renderBoth } from './helpers.ts';
import type { Plugin } from '@picomark/node';

// The top-level nodes as [type, value, start offset, end offset], expected values from remark-parse with remark-gfm and
// remark-frontmatter(['yaml', 'toml']).
const summary = (markdown: string) =>
	markdownToMdast(markdown).children.map((node) => [
		node.type,
		node.value,
		node.position!.start.offset,
		node.position!.end.offset,
	]);

test('frontmatter is detected like remark-frontmatter', () => {
	const cases: [string, unknown[][]][] = [
		['---\na: 1\n---\n', [['yaml', 'a: 1', 0, 12]]],
		['---\n---', [['yaml', '', 0, 7]]],
		['---\n\n---', [['yaml', '', 0, 8]]],
		[
			'---\n\n\n---\nx',
			[
				['yaml', '\n', 0, 9],
				['paragraph', undefined, 10, 11],
			],
		],
		[
			'--- \t\na\n--- \nb',
			[
				['yaml', 'a', 0, 12],
				['paragraph', undefined, 13, 14],
			],
		],
		['+++\na = 1\n+++', [['toml', 'a = 1', 0, 13]]],
		[
			'---\r\na\r\nb\r\n---\r\nx',
			[
				['yaml', 'a\nb', 0, 14],
				['paragraph', undefined, 16, 17],
			],
		],
		['---\ra\r---', [['yaml', 'a', 0, 9]]],
		['---\na\n---x\n+++\n---\n', [['yaml', 'a\n---x\n+++', 0, 18]]],
		['---\n\ta\0\n---', [['yaml', '\ta�', 0, 11]]],
		// Content after frontmatter starts fresh: no setext underline, no lazy continuation.
		[
			'---\na\n---\n===',
			[
				['yaml', 'a', 0, 9],
				['paragraph', undefined, 10, 13],
			],
		],
		// Not frontmatter: a longer fence, indentation, a blank line before it, text after the fence.
		[
			'---\na\n----\n',
			[
				['thematicBreak', undefined, 0, 3],
				['heading', undefined, 4, 10],
			],
		],
		[
			'----\na\n---',
			[
				['thematicBreak', undefined, 0, 4],
				['heading', undefined, 5, 10],
			],
		],
		[
			' ---\na\n---',
			[
				['thematicBreak', undefined, 1, 4],
				['heading', undefined, 5, 10],
			],
		],
		[
			'\n---\na\n---',
			[
				['thematicBreak', undefined, 1, 4],
				['heading', undefined, 5, 10],
			],
		],
		['--- x\na\n---', [['heading', undefined, 0, 11]]],
		// A leading byte order mark isn't content, and offsets don't count it.
		[
			'\uFEFF---\na\n---\n# H',
			[
				['yaml', 'a', 0, 9],
				['heading', undefined, 10, 13],
			],
		],
	];

	for (const [markdown, expected] of cases) {
		expect(summary(markdown), JSON.stringify(markdown)).toStrictEqual(expected);
	}
});

test('lines after frontmatter are counted with any line ending', () => {
	for (const eol of ['\n', '\r\n', '\r']) {
		const [yaml, heading] = markdownToMdast(`---${eol}a: 1${eol}---${eol}${eol}# H${eol}`).children;

		expect(yaml.position!.end, JSON.stringify(eol)).toMatchObject({ line: 3, column: 4 });
		expect(heading.position!.start, JSON.stringify(eol)).toMatchObject({ line: 5, column: 1 });
	}
});

test('an opening fence without a closing one is parsed as if frontmatter were off', () => {
	// remark-frontmatter reads the block quote here as a paragraph.
	const markdown = '---\n> q\n';

	expect(markdownToMdast(markdown)).toStrictEqual(markdownToMdast(markdown, { frontmatter: false }));
	expect(markdownToHtml(markdown)).toBe('<hr />\n<blockquote>\n<p>q</p>\n</blockquote>\n');
	expect(frontmatter(markdown)).toBe(null);
});

test('HTML and hast leave frontmatter out', () => {
	const markdown = '---\ntitle: x\n---\n# Hi\n';

	expect(renderBoth(markdown)).toBe('<h1>Hi</h1>\n');
	expect(plain(markdownToHast(markdown, { position: false }))).toStrictEqual({
		type: 'root',
		children: [{ type: 'element', tagName: 'h1', properties: {}, children: [{ type: 'text', value: 'Hi' }] }],
	});
	expect(markdownToHast('+++\na = 1\n+++\n# Hi', { position: false })).toStrictEqual(
		markdownToHast(markdown, { position: false }),
	);

	const processor = unified().use(picomarkParse).use(remarkRehype).use(rehypeStringify);

	expect(String(processor.processSync(markdown))).toBe('<h1>Hi</h1>');
});

test('frontmatter: false parses the fences as Markdown', () => {
	expect(markdownToHtml('---\ntitle: x\n---\n', { frontmatter: false })).toBe('<hr />\n<h2>title: x</h2>\n');
	expect(markdownToMdast('+++\na\n+++', { frontmatter: false }).children[0].type).toBe('paragraph');
});

test('frontmatter() returns the kind and the raw value', () => {
	expect(frontmatter('---\ntitle: "x"\ntags: [a]\n---\n# Hi')).toStrictEqual({
		kind: 'yaml',
		value: 'title: "x"\ntags: [a]',
	});
	expect(frontmatter('+++\ntitle = "x"\n+++')).toStrictEqual({ kind: 'toml', value: 'title = "x"' });
	expect(frontmatter('\uFEFF---\na\n---')).toStrictEqual({ kind: 'yaml', value: 'a' });
	expect(frontmatter('# Hi\n---\na\n---')).toBe(null);
});

test('plugins visit frontmatter and set its value', () => {
	const seen: string[] = [];
	const plugin: Plugin = {
		name: 'matter',
		yaml(node, ctx) {
			seen.push(`${node.type} ${JSON.stringify(node.value)} ${ctx.textContent(node)}`);
			ctx.set(node, 'value', 'title: y');
		},
	};
	const tree = markdownToMdast('---\ntitle: x\n---\ntext', { plugins: [plugin], position: false });

	expect(seen).toStrictEqual(['yaml "title: x" title: x']);
	expect(plain(tree)).toStrictEqual({
		type: 'root',
		children: [
			{ type: 'yaml', value: 'title: y' },
			{ type: 'paragraph', children: [{ type: 'text', value: 'text' }] },
		],
	});
});

test('plugins insert frontmatter', () => {
	const insert: Plugin = {
		name: 'insert',
		root(node, ctx) {
			ctx.insertBefore(node.children[0], { type: 'toml', value: 'a = 1' });
		},
	};

	expect(markdownToMdast('x', { plugins: [insert], position: false }).children[0]).toStrictEqual({
		type: 'toml',
		value: 'a = 1',
	});
});

test('plugins remove frontmatter', () => {
	const remove: Plugin = {
		name: 'remove',
		yaml(node, ctx) {
			ctx.remove(node);
		},
	};

	expect(
		markdownToMdast('---\na\n---\n# H', { plugins: [remove], position: false }).children.map((node) => node.type),
	).toStrictEqual(['heading']);
	expect(markdownToHtml('---\na\n---\n# H', { plugins: [remove] })).toBe('<h1>H</h1>\n');
});

test('plugins replace frontmatter with content that renders', () => {
	const replace: Plugin = {
		name: 'replace',
		yaml(node, ctx) {
			ctx.replace(node, { type: 'paragraph', children: ['p'] });
		},
	};

	expect(markdownToHtml('---\na\n---\n# H', { plugins: [replace] })).toBe('<p>p</p>\n<h1>H</h1>\n');
});
