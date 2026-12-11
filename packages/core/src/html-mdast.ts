import { fromHast, hastToMarkdown as liteHastToMarkdown } from './html-lite.ts';
import { toMdastNode } from './tree/mdast.ts';
import { runPlugins } from './tree/visit.ts';
import type { Reader } from './html-lite.ts';
import type { MarkdownStyle } from './markdown/options.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { MdastRoot } from './tree/mdast.ts';
import type { Plugin } from './tree/visit.ts';

/** Options of `htmlToMarkdown`: the formatting options of `toMarkdown`, and plugins. */
export type HtmlToMarkdownOptions = MarkdownStyle & {
	/** Plugins to run, in order, on the tree before it's written as Markdown. */
	plugins?: Plugin[];
};

/** Options of `htmlToMdast`. */
export type HtmlToMdastOptions = {
	/** Plugins to run, in order, on the tree before it's returned. */
	plugins?: Plugin[];
};

export function hastToMarkdown(
	read: Reader,
	source: string,
	options: HtmlToMarkdownOptions,
	decode: EntityDecoder,
): string {
	return liteHastToMarkdown(read, source, options, decode, (document) => runPlugins(document, options.plugins));
}

export function hastToMdast(
	read: Reader,
	source: string,
	options: HtmlToMdastOptions,
	position: boolean,
	decode: EntityDecoder,
): MdastRoot {
	const document = fromHast(read, source, decode, (parsed) => runPlugins(parsed, options.plugins));

	return toMdastNode(document.tree, document.root, position) as MdastRoot;
}
