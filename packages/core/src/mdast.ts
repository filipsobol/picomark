import { setEntityDecoder } from './syntax/character-reference.ts';
import { parse } from './tree/build.ts';
import { toMdast } from './tree/mdast.ts';
import { runPlugins } from './tree/visit.ts';
import type { SyntaxOptions } from './lite.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { Document } from './tree/build.ts';
import type { MdastRoot } from './tree/mdast.ts';
import type { Plugin } from './tree/plugin.ts';

export type BaseOptions = SyntaxOptions & {
	/** Plugins to run, in order. For each node, the visitors of all plugins run before the walk moves on. */
	plugins?: Plugin[];
};

/** Options of `markdownToMdast`, `markdownToHast` and the unified parser plugin of `/compat`. */
export type TreeOptions = BaseOptions & {
	/**
	 * Adds source positions to the nodes of the result and the nodes plugins see. Turn it off for more speed. Default:
	 * `true`.
	 */
	position?: boolean;
};

export function markdownToMdast(markdown: string, options: TreeOptions | undefined, decode: EntityDecoder): MdastRoot {
	return toMdast(parseTree(markdown, options, decode), options?.position ?? true);
}

export function parseTree(markdown: string, options: TreeOptions | undefined, decode: EntityDecoder): Document {
	setEntityDecoder(decode);

	const position = options?.position ?? true;
	const document = parse(markdown, options);

	runPlugins(document, options?.plugins, position);

	return document;
}
