// Writes fixtures/html-markdown.json: what rehype-parse + rehype-remark (+ remark-gfm + remark-stringify) make of the
// cases in html-cases.ts (Markdown and mdast with positions) and of the bench fixtures rendered to HTML by
// markdownToHtml (the HTML and the Markdown), so the tests need no oracle. Run with `pnpm generate`.
import { readFileSync, writeFileSync } from 'node:fs';
import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import remarkGfm from 'remark-gfm';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { markdownToHtml } from '@picomark/node';
import { synthetic, withOptions } from './html-cases.ts';
import type { HtmlToMarkdownOptions } from '@picomark/node/html';

const BENCH_FIXTURES = new URL('../../../bench/fixtures/', import.meta.url);
// remark-gfm's options; the others are remark-stringify's.
const TABLE = new Set(['tableCellPadding', 'tablePipeAlign', 'firstLineBlank']);

function oracle(html: string, options: HtmlToMarkdownOptions = {}) {
	const entries = Object.entries(options);
	const gfm = Object.fromEntries(entries.filter(([name]) => TABLE.has(name)));
	const stringify = Object.fromEntries(entries.filter(([name]) => !TABLE.has(name)));
	const processor = unified().use(rehypeParse).use(rehypeRemark).use(remarkGfm, gfm).use(remarkStringify, stringify);
	const tree = processor.runSync(processor.parse(html));

	return { markdown: processor.stringify(tree), mdast: tree };
}

const cases = [
	...Object.entries(synthetic).map(([name, html]): [string, string, HtmlToMarkdownOptions?] => [name, html]),
	...withOptions,
].map(([name, html, options]) => ({ name, html, ...(options && { options }), ...oracle(html, options) }));
const fixtures = Object.fromEntries(
	['small', 'medium', 'gfm', 'chat'].map((name) => {
		const html = markdownToHtml(readFileSync(new URL(`${name}.md`, BENCH_FIXTURES), 'utf8'));

		return [name, { html, markdown: oracle(html).markdown }];
	}),
);
// One case per line keeps the file reviewable without blowing it up with indented positions.
const json = `{\n"cases": [\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n],\n"fixtures": ${JSON.stringify(fixtures, null, 1)}\n}\n`;

writeFileSync(new URL('../fixtures/html-markdown.json', import.meta.url), json);
