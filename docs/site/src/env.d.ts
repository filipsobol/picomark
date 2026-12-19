/// <reference types="vite/client" />

declare module '*.md' {
	import type { MarkdownModule } from '@picomark/vite';

	export const html: MarkdownModule['html'];
	export const toc: MarkdownModule['toc'];
	export const frontmatter: MarkdownModule['frontmatter'];
}
