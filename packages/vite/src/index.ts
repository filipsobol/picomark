import { frontmatter, markdownToHtml } from '@picomark/node';
import { toc } from '@picomark/plugin-toc';
import type { Frontmatter, MarkdownToHtmlOptions } from '@picomark/node';
import type { TocEntry } from '@picomark/plugin-toc';
import type { Plugin } from 'vite';

/** What importing a Markdown file gives. */
export type MarkdownModule = {
	html: string;
	/** The headings. Their ids are in `html`. */
	toc: TocEntry[];
	/** The raw YAML or TOML at the start of the file, or `null`. */
	frontmatter: Frontmatter | null;
};

/**
 * Turns imported Markdown files into their HTML, headings and frontmatter. Takes the options of `markdownToHtml`.
 *
 * ```ts
 * import { html, toc, frontmatter } from './page.md';
 * ```
 */
export function markdown(options: MarkdownToHtmlOptions = {}): Plugin {
	return {
		name: '@picomark/vite',
		transform: {
			filter: { id: /\.md$/ },
			handler(source) {
				let entries: TocEntry[] = [];

				const onEntries = (found: TocEntry[]) => {
					entries = found;
				};

				const html = markdownToHtml(source, {
					...options,
					// `toc` would replace the section under a heading such as `## Contents`, so `heading` matches none.
					plugins: [...(options.plugins ?? []), toc({ heading: '(?!)', onEntries })],
				});

				const matter = options.frontmatter === false ? null : frontmatter(source);

				return {
					code: [
						`export const html = ${JSON.stringify(html)};`,
						`export const toc = ${JSON.stringify(entries)};`,
						`export const frontmatter = ${JSON.stringify(matter)};`,
					].join('\n'),
					map: { mappings: '' },
				};
			},
		},
	};
}
