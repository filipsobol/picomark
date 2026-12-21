import { frontmatter, markdownToHtml } from '@picomark/node';
import type { Frontmatter, MarkdownToHtmlOptions } from '@picomark/node';
import type { Plugin } from 'vite';

/** What importing a Markdown file gives, next to the exports you add. */
export type MarkdownModule = {
	html: string;
	/** The raw YAML or TOML at the start of the file, or `null`. */
	frontmatter: Frontmatter | null;
};

/** The options of `markdownToHtml`, or a function that returns them for each file. What it sets on `page` is exported. */
export type MarkdownOptions = MarkdownToHtmlOptions | ((page: Record<string, unknown>) => MarkdownToHtmlOptions);

/**
 * Turns imported Markdown files into their HTML and frontmatter, and can export what plugins find in them.
 *
 * ```ts
 * markdown((page) => ({
 * 	plugins: [toc({ onEntries: (entries) => { page.toc = entries; } })],
 * }));
 *
 * import { html, frontmatter, toc } from './page.md';
 * ```
 */
export function markdown(options: MarkdownOptions = {}): Plugin {
	return {
		name: '@picomark/vite',
		transform: {
			filter: { id: /\.md$/ },
			handler(source) {
				const page: Record<string, unknown> = {};
				const pageOptions = typeof options === 'function' ? options(page) : options;
				const html = markdownToHtml(source, pageOptions);
				const matter = pageOptions.frontmatter === false ? null : frontmatter(source);

				return {
					code: Object.entries({ ...page, html, frontmatter: matter })
						.map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
						.join('\n'),
					map: { mappings: '' },
				};
			},
		},
	};
}
