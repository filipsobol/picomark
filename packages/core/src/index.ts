import { markdownToHtml as liteToHtml } from './lite.ts';
import { markdownSettings } from './markdown/options.ts';
import { renderMarkdown } from './markdown/writer.ts';
import { parseTree } from './mdast.ts';
import { renderTree } from './render/tree.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { parse } from './tree/build.ts';
import { toHast } from './tree/to-hast.ts';
import { runPlugins } from './tree/visit.ts';
import type { LiteOptions } from './lite.ts';
import type { MarkdownStyle } from './markdown/options.ts';
import type { BaseOptions, TreeOptions } from './mdast.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { HastRoot } from './tree/to-hast.ts';

export { markdownToMdast, type TreeOptions } from './mdast.ts';
export { frontmatter, type Frontmatter } from './parse/frontmatter.ts';
export type { NodeType } from './common/kinds.ts';
export type { Syntax } from './common/syntax.ts';
export type { EntityDecoder } from './syntax/character-reference.ts';

export type { Position } from './tree/arena.ts';
export type { Content, MdastNode, MdastRoot } from './tree/mdast.ts';
export type { HastNode, HastRoot } from './tree/to-hast.ts';
export type { Plugin, Context, NodeView, Visitor } from './tree/plugin.ts';

/** Options of `markdownToHtml`. */
export type MarkdownToHtmlOptions = BaseOptions & LiteOptions;

export function markdownToHtml(
	markdown: string,
	options: MarkdownToHtmlOptions | undefined,
	decode: EntityDecoder,
): string {
	const plugins = options?.plugins;

	if (!plugins?.length) {
		return liteToHtml(markdown, options, decode);
	}

	setEntityDecoder(decode);

	const document = parse(markdown, options, true);

	runPlugins(document, plugins);

	return document.tree.budget.check(renderTree(document, options));
}

/** Options of `markdownToMarkdown`: the formatting options, plus `gfm`, `frontmatter`, `breaks`, `syntax` and `plugins`. */
export type MarkdownToMarkdownOptions = MarkdownStyle & BaseOptions;

export function markdownToMarkdown(
	markdown: string,
	options: MarkdownToMarkdownOptions | undefined = {},
	decode: EntityDecoder,
): string {
	setEntityDecoder(decode);

	const settings = markdownSettings(options);
	const document = parse(markdown, options);

	runPlugins(document, options.plugins);

	return document.tree.budget.check(renderMarkdown(document, settings, options));
}

/** Options of `markdownToHast`. */
export type MarkdownToHastOptions = TreeOptions & Pick<LiteOptions, 'allowDangerousHtml'>;

export function markdownToHast(
	markdown: string,
	options: MarkdownToHastOptions | undefined,
	decode: EntityDecoder,
): HastRoot {
	return toHast(parseTree(markdown, options, decode), options?.position ?? true, options);
}
