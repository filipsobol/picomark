import {
	toHast as coreToHast,
	toHtml as coreToHtml,
	toMarkdown as coreToMarkdown,
	toMdast as coreToMdast,
} from '@picomark/core';
import { decodeEntity } from './entity.ts';
import type { HastRoot, MarkdownOptions, MdastRoot, Options, TreeOptions } from '@picomark/core';

export {
	type Content,
	type Context,
	type Frontmatter,
	type HastNode,
	type HastRoot,
	type MarkdownOptions,
	type MdastNode,
	type MdastRoot,
	type NodeView,
	type Options,
	type Plugin,
	type Position,
	type TreeOptions,
	type Visitor,
	frontmatter,
} from '@picomark/core';

/**
 * Converts Markdown to HTML, following CommonMark and, by default, GFM. It doesn't sanitize the HTML: sanitize the
 * output before showing Markdown you don't trust. Throws if the output would get far too big.
 *
 * ```ts
 * toHtml('# **Hello** world!'); // '<h1><strong>Hello</strong> world!</h1>\n'
 * ```
 */
export function toHtml(markdown: string, options?: Options): string {
	return coreToHtml(markdown, options, decodeEntity);
}

/**
 * Parses Markdown to a plain mdast tree, like remark-parse with remark-gfm and remark-frontmatter (YAML and TOML). Raw
 * HTML stays in `html` nodes, unsanitized. Throws if plugins make the tree far too big.
 */
export function toMdast(markdown: string, options?: TreeOptions): MdastRoot {
	return coreToMdast(markdown, options, decodeEntity);
}

/**
 * Formats Markdown, or writes it back after plugins changed it, like remark-stringify with remark-gfm and
 * remark-frontmatter. Throws for formatting options that aren't allowed, and if the output would get far too big.
 *
 * ```ts
 * toMarkdown('* a\n\n*b*', { bullet: '-', emphasis: '_' }); // '- a\n\n_b_\n'
 * ```
 */
export function toMarkdown(markdown: string, options?: MarkdownOptions): string {
	return coreToMarkdown(markdown, options, decodeEntity);
}

/**
 * Parses Markdown to a plain hast tree, as remark-rehype makes it with `allowDangerousHtml: true`. Raw HTML stays in
 * `raw` nodes, unsanitized. Throws if the tree would get far too big.
 */
export function toHast(markdown: string, options?: TreeOptions): HastRoot {
	return coreToHast(markdown, options, decodeEntity);
}
