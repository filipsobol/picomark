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

test('exports the HTML', async () => {
	expect({ ...(await load('# A\n\n"\u2028${d}`', markdown())) }).toEqual({
		html: '<h1>A</h1>\n<p>&quot;\u2028${d}`</p>\n',
		frontmatter: null,
	});
});

test('passes the options on', async () => {
	const { html } = await load(
		'# a\nb\nc',
		markdown({
			breaks: true,
			plugins: [{ name: 'ids', heading: (node, ctx) => ctx.setAttribute(node, 'id', 'x') }],
		}),
	);

	expect(html).toBe('<h1 id="x">a</h1>\n<p>b<br />\nc</p>\n');
});

test('exports what the options set on the page, for each file', async () => {
	const plugin = markdown((page) => ({
		breaks: true,
		plugins: [
			{
				name: 'title',
				heading(node, ctx) {
					page.title = { text: ctx.textContent(node) };
				},
			},
		],
	}));

	expect({ ...(await load('# a\n\nb\nc', plugin)) }).toEqual({
		html: '<h1>a</h1>\n<p>b<br />\nc</p>\n',
		title: { text: 'a' },
		frontmatter: null,
	});
	expect(await load('b', plugin)).not.toHaveProperty('title');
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
