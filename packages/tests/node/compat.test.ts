import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { expect, test } from 'vitest';
import * as compat from '@picomark/node/compat';
import picomarkParse from '@picomark/node/compat';
import { htmlToMarkdown } from '@picomark/node/html';
import { fixtures, plain } from './helpers.ts';
import type { Plugin } from '@picomark/node';
import type { Preset } from 'unified';

const rehype: Preset = {
	plugins: [
		[remarkRehype, { allowDangerousHtml: true }],
		rehypeSlug,
		[rehypeAutolinkHeadings, { behavior: 'append' }],
		[rehypeStringify, { allowDangerousHtml: true }],
	],
};
const remark = unified().use(remarkParse).use(remarkGfm).use(rehype).freeze();
// remark without remark-frontmatter, which isn't a dev dependency. tree.test.ts compares the trees on all inputs.
const picomark = unified().use(picomarkParse, { frontmatter: false }).use(rehype).freeze();

test.each(fixtures)(
	'@picomark/node/compat runs rehype-slug and rehype-autolink-headings like remark on $name',
	({ markdown }) => {
		expect(String(picomark.processSync(markdown))).toBe(String(remark.processSync(markdown)));
	},
);

test('@picomark/node/compat passes picomark plugins to the tree', () => {
	const rename: Plugin = {
		name: 'rename',
		text(node, ctx) {
			ctx.set(node, 'value', 'Bye');
		},
	};
	const processor = unified()
		.use(picomarkParse, { plugins: [rename] })
		.use(rehype);

	expect(String(processor.processSync('# Hello'))).toBe(
		'<h1 id="bye">Bye<a aria-hidden="true" tabindex="-1" href="#bye"><span class="icon icon-link"></span></a></h1>',
	);
});

test('@picomark/node/compat exports only the parser plugin', () => {
	expect(Object.keys(compat)).toStrictEqual(['default']);
});

test('@picomark/node/compat passes options and positions to the tree', () => {
	const processor = unified().use(picomarkParse, { gfm: false, position: false });

	expect(plain(processor.parse('~~a~~'))).toStrictEqual({
		type: 'root',
		children: [{ type: 'paragraph', children: [{ type: 'text', value: '~~a~~' }] }],
	});

	const tree = unified().use(picomarkParse).parse('a\n\nb') as unknown as { children: { position: unknown }[] };

	expect(tree.children[1].position).toStrictEqual({
		start: { line: 3, column: 1, offset: 3 },
		end: { line: 3, column: 2, offset: 4 },
	});
});

test('@picomark/node/compat ignores micromark extensions', () => {
	// remark-gfm registers its syntax as micromark extensions, which picomark's parser doesn't read.
	const processor = unified().use(remarkGfm).use(picomarkParse, { gfm: false, position: false }).freeze();

	expect(processor.data('micromarkExtensions')).toHaveLength(1);
	expect(plain(processor.parse('~~a~~'))).toStrictEqual({
		type: 'root',
		children: [{ type: 'paragraph', children: [{ type: 'text', value: '~~a~~' }] }],
	});
});

test('@picomark/node/compat with remark-stringify needs remark-gfm and remark-frontmatter to serialize', () => {
	const processor = unified().use(picomarkParse).use(remarkStringify);

	expect(() => processor.processSync('| a |\n| - |')).toThrow('Cannot handle unknown node `table`');
	expect(() => processor.processSync('---\nx: 1\n---')).toThrow('Cannot handle unknown node `yaml`');
	expect(String(processor.processSync('- [ ] t'))).toBe('* t\n');

	const gfm = unified().use(picomarkParse).use(remarkGfm).use(remarkStringify);

	expect(String(gfm.processSync('| a |\n| - |\n\n- [ ] t'))).toBe('| a |\n| - |\n\n* [ ] t\n');
});

// Unlike CommonMark, remark reads a list that starts a container right after a paragraph line as text when it starts at
// a number other than 1 or with an empty item. A blank line before it, or a first line of only `>` in a block quote, keeps
// escaped text and code from turning into HTML.
test.each([
	[
		'an ordered list in a block quote',
		'<ul><li>a<blockquote><ol start=7><li><pre>&lt;img src=x&gt;</pre></ol></blockquote></ul>',
		'* a\n  >\n  > 7. ```\n  >    <img src=x>\n  >    ```\n',
	],
	[
		'an ordered list in a list',
		'<ul><li>a<ul><li><ol start=7><li><pre>&lt;img src=x&gt;</pre></ol></ul></ul>',
		'* a\n\n  * 7. ```\n       <img src=x>\n       ```\n',
	],
	[
		'an ordered list with an empty first item in a list',
		'<ul><li>a<ul><li><ol><li></li><li><pre>&lt;img src=x&gt;</pre></ol></ul></ul>',
		'* a\n\n  * 1.\n    2. ```\n       <img src=x>\n       ```\n',
	],
])('remark reads %s after text from htmlToMarkdown as a list', (_, html, markdown) => {
	const processor = unified().use(remarkParse).use(remarkGfm);

	expect(htmlToMarkdown(html)).toBe(markdown);
	expect(JSON.stringify(processor.parse(markdown))).not.toContain('"html"');
});
