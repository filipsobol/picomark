import { hastToMarkdown, hastToMdast } from '@picomark/core/html-mdast';
import { decodeEntity } from './entity.ts';
import { read } from './html-read.ts';
import type { MdastRoot } from '@picomark/core';
import type {
	HtmlToMarkdownOptions as MarkdownOptions,
	HtmlToMdastOptions as Options,
} from '@picomark/core/html-mdast';

/** Options of `htmlToMarkdown`: the formatting options of `markdownToMarkdown`, `syntax`, plugins and positions. */
export type HtmlToMarkdownOptions = MarkdownOptions & {
	/**
	 * Adds positions, as offsets in the HTML, to the nodes that plugins see. Turn it off for more speed. Default:
	 * `true`.
	 */
	position?: boolean;
};

/**
 * Converts an HTML document to Markdown, like rehype-parse, rehype-remark, remark-gfm and remark-stringify. It keeps
 * only what Markdown can express. It doesn't sanitize: links keep their URLs. Throws for formatting options that
 * aren't allowed, if the HTML is nested too deeply, and if the output would get far too big.
 *
 * ```ts
 * htmlToMarkdown('<h1>Hello</h1><p>Some <em>text</em>.</p>'); // '# Hello\n\nSome *text*.\n'
 * ```
 */
export function htmlToMarkdown(html: string, options: HtmlToMarkdownOptions = {}): string {
	// Only plugins see positions, which cost parse5 about a quarter of its time.
	const locations = (options.position ?? true) && Boolean(options.plugins?.length);

	return hastToMarkdown((budget) => read(html, locations, budget), html, options, decodeEntity);
}

/** Options of `htmlToMdast`: plugins and positions. */
export type HtmlToMdastOptions = Options & {
	/**
	 * Adds positions, as offsets in the HTML, to the nodes of the result and the nodes plugins see, as rehype-remark
	 * sets them. Turn it off for more speed. Default: `true`.
	 */
	position?: boolean;
};

/**
 * Converts an HTML document to a plain mdast tree, like rehype-parse and rehype-remark. Throws if the HTML is nested
 * too deeply or the tree would get far too big.
 */
export function htmlToMdast(html: string, options: HtmlToMdastOptions = {}): MdastRoot {
	const position = options.position ?? true;

	return hastToMdast((budget) => read(html, position, budget), html, options, position, decodeEntity);
}
