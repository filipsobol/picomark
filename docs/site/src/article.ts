import template from './article.html?raw';
import { layout } from './layout.ts';
import { NAVIGATION } from './navigation.ts';
import { escapeHtml, fill } from './template.ts';
import type { Page } from './navigation.ts';
import type { MarkdownModule } from '@picomark/vite';

function sidebar(current: string): string {
	const item = ({ slug, title }: Page) =>
		`<li><a href="/docs/${slug}"${slug === current ? ' aria-current="page"' : ''}>${title}</a></li>`;

	return NAVIGATION.map(({ title, pages }) => `<p>${title}</p><ul>${pages.map(item).join('')}</ul>`).join('');
}

function tableOfContents(toc: MarkdownModule['toc']): string {
	const items = toc
		.filter(({ depth }) => depth === 2 || depth === 3)
		.map(
			({ depth, text, id }) =>
				`<li${depth === 3 ? ' class="pl-3"' : ''}><a href="#${escapeHtml(id)}">${escapeHtml(text)}</a></li>`,
		);

	return items.length > 0
		? `<nav class="side-nav side-column max-xl:hidden" aria-label="On this page"><p>On this page</p><ul>${items.join('')}</ul></nav>`
		: '';
}

export function article({ slug, title, description }: Page, { html, toc }: MarkdownModule): string {
	return layout({
		title: `${title} | picomark`,
		description,
		path: `/docs/${slug}`,
		head: `<link rel="alternate" type="text/markdown" href="/docs/${slug}.md" />`,
		main: fill(template, { slug, sidebar: sidebar(slug), content: html, toc: tableOfContents(toc) }),
	});
}
