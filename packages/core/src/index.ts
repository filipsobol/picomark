import { markdownToHtml as liteToHtml } from './lite.ts';
import { markdownSettings } from './markdown/options.ts';
import { renderMarkdown } from './markdown/writer.ts';
import { renderTree } from './render/tree.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { releaseData } from './tree/arena.ts';
import { parse } from './tree/build.ts';
import { toMdastNode } from './tree/mdast.ts';
import { mdastToHast } from './tree/to-hast.ts';
import { runPlugins } from './tree/visit.ts';
import type { Budget } from './common/budget.ts';
import type { LiteOptions, SyntaxOptions } from './lite.ts';
import type { MarkdownStyle } from './markdown/options.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { MdastRoot } from './tree/mdast.ts';
import type { Plugin } from './tree/plugin.ts';
import type { HastRoot } from './tree/to-hast.ts';

export { frontmatter, type Frontmatter } from './parse/frontmatter.ts';
export type { Syntax } from './common/syntax.ts';
export type { EntityDecoder } from './syntax/character-reference.ts';

export type { Position } from './tree/arena.ts';
export type { Content, MdastNode, MdastRoot } from './tree/mdast.ts';
export type { HastNode, HastRoot } from './tree/to-hast.ts';
export type { Plugin, Context, NodeView, Visitor } from './tree/plugin.ts';

type BaseOptions = SyntaxOptions & {
	/** Plugins to run, in order. For each node, the visitors of all plugins run before the walk moves on. */
	plugins?: Plugin[];
};

/** Options of `markdownToHtml`. */
export type MarkdownToHtmlOptions = BaseOptions & LiteOptions;

/** Options of `markdownToMdast`, `markdownToHast` and the unified parser plugin of `/compat`. */
export type TreeOptions = BaseOptions & {
	/**
	 * Adds source positions to the nodes of the result and the nodes plugins see. Turn it off for more speed. Default:
	 * `true`.
	 */
	position?: boolean;
};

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

	const document = parse(markdown, options, false, true);

	runPlugins(document, plugins);

	const html = renderTree(document, options?.tagFilter ?? false);

	releaseData(document.tree);

	if (document.lazy) {
		document.lazy.blocks.release();
	}

	return document.tree.budget.check(html);
}

export function markdownToMdast(markdown: string, options: TreeOptions | undefined, decode: EntityDecoder): MdastRoot {
	return mdast(markdown, options, decode).root;
}

function mdast(
	markdown: string,
	options: TreeOptions | undefined,
	decode: EntityDecoder,
): { root: MdastRoot; budget: Budget } {
	setEntityDecoder(decode);

	const position = options?.position ?? true;
	const document = parse(markdown, options, position);

	runPlugins(document, options?.plugins, position);

	return { root: toMdastNode(document.tree, document.root, position) as MdastRoot, budget: document.tree.budget };
}

/** Options of `markdownToMarkdown`: the formatting options, plus `gfm`, `frontmatter`, `syntax` and `plugins`. */
export type MarkdownToMarkdownOptions = MarkdownStyle & BaseOptions;

export function markdownToMarkdown(
	markdown: string,
	options: MarkdownToMarkdownOptions | undefined = {},
	decode: EntityDecoder,
): string {
	setEntityDecoder(decode);

	const gfm = options.gfm ?? true;
	const frontmatter = options.frontmatter ?? true;
	const settings = markdownSettings(options);
	const document = parse(markdown, options, false);

	runPlugins(document, options.plugins);

	return document.tree.budget.check(renderMarkdown(document, gfm, frontmatter, settings));
}

export function markdownToHast(markdown: string, options: TreeOptions | undefined, decode: EntityDecoder): HastRoot {
	const { root, budget } = mdast(markdown, options, decode);

	return mdastToHast(root, budget);
}
