import template from './article.html?raw';
import { layout } from './layout.ts';
import { NAVIGATION } from './navigation.ts';
import { escapeHtml, fill } from './template.ts';
import type { Link, Page } from './navigation.ts';
import type { TocEntry } from '@picomark/plugin-toc';
import type { MarkdownModule } from '@picomark/vite';

/** `toc` is set in `vite.config.ts`. */
export type MarkdownPage = MarkdownModule & { toc: TocEntry[] };

function sidebar(current: string, plugins: boolean): string {
	const item = ({ slug, title }: Page | Link) =>
		`<li><a href="/docs/${slug}"${slug === current ? ' aria-current="page"' : ''}>${escapeHtml(title)}</a></li>`;

	return NAVIGATION.filter((group) => Boolean(group.plugins) === plugins)
		.map(({ title, pages }) => `<p>${title}</p><ul>${pages.map(item).join('')}</ul>`)
		.join('');
}

function tableOfContents(toc: TocEntry[]): string {
	const items = toc
		.filter(({ depth }) => depth === 2 || depth === 3)
		.map(
			({ depth, text, id }) =>
				`<li><a${depth === 3 ? ' class="pl-6"' : ''} href="#${escapeHtml(id)}">${escapeHtml(text)}</a></li>`,
		);

	return items.length > 0
		? `<nav class="side-nav side-column max-xl:hidden" aria-label="On this page"><p>On this page</p><ul>${items.join('')}</ul></nav>`
		: '';
}

/** `file` is the path of the page's source in the repository. */
export function article(page: Page, file: string, { html, toc }: MarkdownPage): string {
	const { slug, title, description } = page;
	const plugins = NAVIGATION.some((group) => group.plugins && group.pages.includes(page));

	return layout({
		title: `${title} | picomark`,
		description,
		path: `/docs/${slug}`,
		section: plugins ? '/docs/plugins' : '/docs/getting-started',
		head: `<link rel="alternate" type="text/markdown" href="/docs/${slug}.md" />`,
		main: fill(template, {
			slug,
			file,
			section: plugins ? 'Plugins' : 'Documentation',
			sidebar: sidebar(slug, plugins),
			content: html,
			toc: tableOfContents(toc),
		}),
	});
}
