/// <reference types="vite/client" />

declare module '*.md' {
	import type { TocEntry } from '@picomark/plugin-toc';
	import type { MarkdownModule } from '@picomark/vite';

	export const html: MarkdownModule['html'];
	export const toc: TocEntry[];
	export const frontmatter: MarkdownModule['frontmatter'];
}
