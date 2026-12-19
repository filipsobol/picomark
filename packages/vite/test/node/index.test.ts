import { build } from 'vite';
import { expect, test } from 'vitest';
import { markdown } from '../../src/index.ts';
import type { MarkdownModule } from '../../src/index.ts';
import type { Plugin, Rolldown } from 'vite';

// Bundles an import of a Markdown file with the given source, and runs the result.
async function load(source: string, plugin: Plugin, query = ''): Promise<MarkdownModule & { default?: string }> {
	const files: Record<string, string> = {
		'/entry.js': `export * from '/page.md${query}';`,
		[`/page.md${query}`]: source,
	};
	const { output } = (await build({
		configFile: false,
		logLevel: 'error',
		plugins: [
			{
				name: 'files',
				enforce: 'pre',
				resolveId: (id) => (id in files ? id : undefined),
				load: (id) => files[id],
			},
			plugin,
		],
		build: { write: false, rolldownOptions: { input: '/entry.js', preserveEntrySignatures: 'strict' } },
	})) as Rolldown.RolldownOutput;

	return import(`data:text/javascript,${encodeURIComponent(output[0].code)}`);
}

test('exports the HTML and the headings', async () => {
	expect({ ...(await load('# A & B\n\n## `c`\n\n"\u2028${d}`', markdown())) }).toEqual({
		html: '<h1 id="a--b">A &amp; B</h1>\n<h2 id="c"><code>c</code></h2>\n<p>&quot;\u2028${d}`</p>\n',
		toc: [
			{ depth: 1, text: 'A & B', id: 'a--b' },
			{ depth: 2, text: 'c', id: 'c' },
		],
		frontmatter: null,
	});
});

test('passes the options on, and lists the headings as other plugins leave them', async () => {
	const { html, toc } = await load(
		'# a\nb',
		markdown({
			breaks: true,
			plugins: [{ name: 'ids', heading: (node, ctx) => ctx.setAttribute(node, 'id', 'x') }],
		}),
	);

	expect(html).toBe('<h1 id="x">a</h1>\n<p>b</p>\n');
	expect(toc).toEqual([{ depth: 1, text: 'a', id: 'x' }]);
});

test('keeps the section under a "Contents" heading', async () => {
	const { html, toc } = await load('# a\n\n## Contents\n\nb\n\n## c', markdown());

	expect(html).toContain('<h2 id="contents">Contents</h2>\n<p>b</p>');
	expect(toc.map(({ text }) => text)).toEqual(['a', 'Contents', 'c']);
});

test('exports the raw frontmatter, unless the option is off', async () => {
	const source = '---\ntitle: "a"\n---\n\nb';

	expect(await load(source, markdown())).toMatchObject({
		html: '<p>b</p>\n',
		frontmatter: { kind: 'yaml', value: 'title: "a"' },
	});
	expect((await load(source, markdown({ frontmatter: false }))).frontmatter).toBeNull();
});

test('leaves imports with a query alone', async () => {
	expect({ ...(await load('export const html = 1;', markdown(), '?raw-js')) }).toEqual({ html: 1 });
});
