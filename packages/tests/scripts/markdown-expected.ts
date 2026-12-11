// Writes fixtures/markdown.json: what remark-stringify writes for the spec examples and the bench fixtures, so the tests
// need no oracle. spec.json uses plain remark, the rest remark-gfm and remark-frontmatter. Run with `pnpm generate`.
import { readFileSync, writeFileSync } from 'node:fs';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const BENCH_FIXTURES = new URL('../../../bench/fixtures/', import.meta.url);

const plain = unified().use(remarkParse).use(remarkStringify);
const full = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ['yaml', 'toml']).use(remarkStringify);
const expected = (markdown: string, processor: typeof plain) => String(processor.processSync(markdown));
const result: Record<string, unknown> = {};

for (const file of ['spec.json', 'gfm-spec.json', 'footnotes.json']) {
	const processor = file === 'spec.json' ? plain : full;
	const examples: { markdown: string }[] = JSON.parse(readFileSync(new URL(file, FIXTURES), 'utf8'));

	result[file] = examples.map((example) => expected(example.markdown, processor));
}

result.fixtures = Object.fromEntries(
	['small', 'medium', 'gfm', 'chat'].map((name) => [
		name,
		expected(readFileSync(new URL(`${name}.md`, BENCH_FIXTURES), 'utf8'), full),
	]),
);
writeFileSync(new URL('markdown.json', FIXTURES), JSON.stringify(result, null, 1) + '\n');
