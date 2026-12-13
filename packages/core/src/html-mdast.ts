import { fromHast, hastToMarkdown as liteHastToMarkdown } from './html-lite.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { toMdastNode } from './tree/mdast.ts';
import { runPlugins } from './tree/visit.ts';
import type { HtmlToMarkdownOptions as LiteOptions, Reader } from './html-lite.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { MdastRoot } from './tree/mdast.ts';
import type { Plugin } from './tree/plugin.ts';

/** Options of `htmlToMarkdown`: the formatting options of `markdownToMarkdown`, `syntax` and plugins. */
export type HtmlToMarkdownOptions = LiteOptions & {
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
	// Only plugins can insert references, whose labels the writer may have to decode.
	setEntityDecoder(decode);

	return liteHastToMarkdown(read, source, options, (document) => runPlugins(document, options.plugins));
}

export function hastToMdast(
	read: Reader,
	source: string,
	options: HtmlToMdastOptions,
	position: boolean,
	decode: EntityDecoder,
): MdastRoot {
	setEntityDecoder(decode);

	const document = fromHast(read, source, (parsed) => runPlugins(parsed, options.plugins));

	return toMdastNode(document.tree, document.root, position) as MdastRoot;
}
