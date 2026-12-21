import {
	markdownToHast as coreToHast,
	markdownToHtml as coreToHtml,
	markdownToMarkdown as coreToMarkdown,
	markdownToMdast as coreToMdast,
} from '@picomark/core';
import { decodeEntity } from './entity.ts';
import type {
	HastRoot,
	MarkdownToHastOptions,
	MarkdownToHtmlOptions,
	MarkdownToMarkdownOptions,
	MdastRoot,
	TreeOptions,
} from '@picomark/core';

export {
	type Content,
	type Context,
	type Frontmatter,
	type HastNode,
	type HastRoot,
	type MarkdownToHastOptions,
	type MarkdownToHtmlOptions,
	type MarkdownToMarkdownOptions,
	type MdastNode,
	type MdastRoot,
	type NodeType,
	type NodeView,
	type Plugin,
	type Position,
	type Syntax,
	type TreeOptions,
	type Visitor,
	frontmatter,
} from '@picomark/core';

/**
 * Converts Markdown to HTML, following CommonMark and, by default, GFM. Raw HTML shows as text, unless you set
 * `allowDangerousHtml`, and unsafe links are blocked. Throws if the output would get far too big.
 *
 * ```ts
 * markdownToHtml('# **Hello** world!'); // '<h1><strong>Hello</strong> world!</h1>\n'
 * ```
 */
export function markdownToHtml(markdown: string, options?: MarkdownToHtmlOptions): string {
	return coreToHtml(markdown, options, decodeEntity);
}

/**
 * Parses Markdown to a plain mdast tree, like remark-parse with remark-gfm and remark-frontmatter (YAML and TOML). Raw
 * HTML stays in `html` nodes, unsanitized. Throws if plugins make the tree far too big.
 */
export function markdownToMdast(markdown: string, options?: TreeOptions): MdastRoot {
	return coreToMdast(markdown, options, decodeEntity);
}

/**
 * Formats Markdown, or writes it back after plugins changed it, like remark-stringify with remark-gfm and
 * remark-frontmatter. Throws for formatting options that aren't allowed, and if the output would get far too big.
 *
 * ```ts
 * markdownToMarkdown('* a\n\n*b*', { bullet: '-', emphasis: '_' }); // '- a\n\n_b_\n'
 * ```
 */
export function markdownToMarkdown(markdown: string, options?: MarkdownToMarkdownOptions): string {
	return coreToMarkdown(markdown, options, decodeEntity);
}

/**
 * Parses Markdown to a plain hast tree, like remark-rehype. Unsafe links are blocked, and raw HTML becomes text. With
 * `allowDangerousHtml`, it stays in `raw` nodes, like the `raw` nodes that plugins insert. Throws if the tree would get
 * far too big.
 */
export function markdownToHast(markdown: string, options?: MarkdownToHastOptions): HastRoot {
	return coreToHast(markdown, options, decodeEntity);
}
