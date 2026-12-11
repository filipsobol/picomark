import { hastToMarkdown, hastToMdast } from '@picomark/core/html-mdast';
import { decodeEntity } from './entity.ts';
import { read } from './html-read.ts';
import type { MdastRoot } from '@picomark/core';
import type { HtmlToMarkdownOptions, HtmlToMdastOptions } from '@picomark/core/html-mdast';

export type { HtmlToMarkdownOptions, HtmlToMdastOptions } from '@picomark/core/html-mdast';

/**
 * Converts HTML to Markdown, like rehype-parse, rehype-remark, remark-gfm and remark-stringify. It keeps only what
 * Markdown can express. It doesn't sanitize: links keep their URLs. A string is parsed as a document by the browser's
 * `DOMParser`. A `Document` or `DocumentFragment` converts like a whole document, and any other node, such as an
 * `Element`, on its own, without the paragraphs a document would wrap loose text in. Throws for formatting options
 * that aren't allowed, if the HTML is nested too deeply, if the output would get far too big, and for a string where
 * there is no `DOMParser`.
 *
 * ```ts
 * htmlToMarkdown(document.querySelector('article')!);
 * ```
 */
export function htmlToMarkdown(html: string | Node, options: HtmlToMarkdownOptions = {}): string {
	return hastToMarkdown((budget) => read(html, budget), '', options, decodeEntity);
}

/**
 * Converts HTML to a plain mdast tree, like rehype-parse and rehype-remark, without positions. Takes the same input as
 * `htmlToMarkdown`. Throws if the HTML is nested too deeply, if the tree would get far too big, and for a string where
 * there is no `DOMParser`.
 */
export function htmlToMdast(html: string | Node, options: HtmlToMdastOptions = {}): MdastRoot {
	return hastToMdast((budget) => read(html, budget), '', options, false, decodeEntity);
}
