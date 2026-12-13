// Plugins and mdast live in `@picomark/core/html-mdast`, so the `/html/lite` entries never load the plugin runner.

import { Budget } from './common/budget.ts';
import { mergeSyntax } from './common/syntax.ts';
import { Converter } from './html/converter.ts';
import { minifyWhitespace } from './html/minify.ts';
import { markdownSettings } from './markdown/options.ts';
import { renderMarkdown } from './markdown/writer.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { Tree } from './tree/arena.ts';
import type { Syntax, SyntaxHooks } from './common/syntax.ts';
import type { Hast } from './html/hast.ts';
import type { MarkdownStyle } from './markdown/options.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';
import type { Document } from './tree/build.ts';

export { Hast, ROOT, TEXT } from './html/hast.ts';
export type { Budget } from './common/budget.ts';
export type { MarkdownStyle } from './markdown/options.ts';

/** Options of `htmlToMarkdown` from `/html/lite`: the formatting options of `markdownToMarkdown`, and `syntax`. */
export type HtmlToMarkdownOptions = MarkdownStyle & {
	/** Syntax that will read the Markdown, so that text isn't written as that syntax. Default: none. */
	syntax?: readonly Syntax[];
};

export type Reader = (budget: Budget) => Hast;
export type PluginStep = (document: Document) => void;

// Options are checked before `read` parses anything.
export function hastToMarkdown(
	read: Reader,
	source: string,
	options: HtmlToMarkdownOptions,
	decode: EntityDecoder,
	plugins?: PluginStep,
): string {
	const settings = markdownSettings(options);
	const document = fromHast(read, source, decode, plugins, mergeSyntax(options.syntax));

	// Text is escaped as with frontmatter on, which `markdownToHtml` detects by default, so `+++` and `---` in text
	// can't turn the document into frontmatter. Without remark-frontmatter, remark-stringify doesn't escape them.
	return document.tree.budget.check(renderMarkdown(document, true, true, settings));
}

export function fromHast(
	read: Reader,
	source: string,
	decode: EntityDecoder,
	plugins: PluginStep | undefined,
	syntax?: SyntaxHooks,
): Document {
	setEntityDecoder(decode);

	const budget = new Budget(source.length);
	const hast = read(budget);

	minifyWhitespace(hast);

	const tree = new Tree(budget, source, undefined, syntax);
	const root = new Converter(hast, tree).root();
	const document = { tree, root, definitions: new Map(), footnotes: new Map(), stale: false, lazy: undefined };

	plugins?.(document);

	return document;
}
