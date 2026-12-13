import { hastToMarkdown } from '@picomark/core/html-lite';
import { decodeEntity } from './entity.ts';
import { read } from './html-read.ts';
import type { HtmlToMarkdownOptions } from '@picomark/core/html-lite';

export type { HtmlToMarkdownOptions };

/**
 * Converts HTML to Markdown, like `htmlToMarkdown` from `/html`, but only with syntax plugins, so it loads faster
 * and makes smaller bundles. Takes a string or a DOM node.
 */
export function htmlToMarkdown(html: string | Node, options: HtmlToMarkdownOptions = {}): string {
	return hastToMarkdown((budget) => read(html, budget), '', options, decodeEntity);
}
