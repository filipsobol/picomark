import { hastToMarkdown } from '@picomark/core/html-lite';
import { decodeEntity } from './entity.ts';
import { read } from './html-read.ts';
import type { MarkdownStyle } from '@picomark/core/html-lite';

export type { MarkdownStyle as HtmlToMarkdownOptions };

/**
 * Converts HTML to Markdown, like `htmlToMarkdown` from `/html`, but without plugins, so it loads faster and makes
 * smaller bundles.
 */
export function htmlToMarkdown(html: string, options: MarkdownStyle = {}): string {
	return hastToMarkdown((budget) => read(html, false, budget), html, options, decodeEntity);
}
