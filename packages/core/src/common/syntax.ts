import { DIRECTIVE, INLINE_MATH } from './kinds.ts';
import type { Block } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { MATH } from './kinds.ts';

/** Markdown syntax for the `syntax` option, made by a picomark package such as `@picomark/plugin-math`. */
export type Syntax = {
	/** Internal: may change in any release. */
	readonly [hook in keyof SyntaxHooks]?: object;
};

/**
 * What's in a `Syntax`. Apart from it, as classes with private members, such as `Blocks`, have different types in each
 * version of core, and an app can have two.
 */
export type SyntaxHooks = {
	readonly [INLINE_MATH]?: NodeSyntax;
	readonly [MATH]?: NodeSyntax;
	readonly [DIRECTIVE]?: DirectiveSyntax;
	readonly rawHtml?: RawHtmlSyntax;
	readonly emphasis?: EmphasisSyntax;
};

/** The kinds of nodes that only the `syntax` option makes. */
export type SyntaxKind = keyof SyntaxHooks & number;

/** What nodes of one kind turn into, from `value`, their value in the tree. */
export type NodeSyntax = {
	/**
	 * The HTML in parts, which joined are all of it after the first `<`. Children go before `end`. The attributes are
	 * ` name="value"` each, so that those from plugins can replace them.
	 */
	html(value: string): [tag: string, attributes: string, content: string, end: string];
	/** The same as mdast `data`, for remark-rehype. */
	data(value: string): { hName: string; hProperties?: Record<string, unknown>; hChildren?: unknown[] };
	/** The node as Markdown. `extra` is the `meta` of math, or the content of a directive's label, if it has one. */
	markdown(value: string, extra: string | null): string;
};

/** A line of only colons: where they start, and how many there are. */
export type ColonLine = [column: number, size: number];

/** Container directives, whose value is their name and attributes as in Markdown. `markdown` makes the first line, without its colons. */
export type DirectiveSyntax = NodeSyntax & {
	/** Opens a directive on the current line, or returns false. `unescape` is the parser's `unescapeMarkdown`. */
	start(blocks: Blocks, parentDepth: number, unescape: (text: string) => string): boolean;
	/** Adds the lines of `content` that could end a directive, as Markdown that starts at `column`. */
	addColonLines(lines: ColonLine[], content: string, column: number): void;
	/** The fence for a directive at `column`, which none of `lines` in it ends. */
	fence(lines: ColonLine[], column: number): string;
	/** The mdast fields that `value` holds. */
	fields(value: string): Record<string, unknown>;
	/** The value for mdast `fields`. Throws if Markdown can't hold them. */
	value(fields: Record<string, unknown>): string;
};

/** Raw HTML that goes on where CommonMark would end it. It stays a normal `html` node. */
export type RawHtmlSyntax = {
	/** Where inline HTML ends that starts with the tag or comment from `start` to `end`: at `end`, or after it. */
	inlineEnd(text: string, start: number, end: number): number;
	/** Whether HTML `block` goes on after the current line, a blank one. `block` keeps its `indent` for this hook. */
	continues(blocks: Blocks, block: Block): boolean;
	/** `html` without the parts where it goes on after blank lines. */
	outside(html: string): string;
};

/** Other rules for where emphasis, strong and strikethrough open and close. */
export type EmphasisSyntax = {
	/**
	 * Whether a run of `code` between `left` and `right` can both open and close. The parser passes its whole text as both,
	 * so that it doesn't copy it, and the run from `start` to `end` in it.
	 */
	both(code: number, left: string, right: string, start?: number, end?: number): boolean;
};

/** The `syntax` option as one object, or `undefined` without any. */
export function mergeSyntax(syntax: readonly Syntax[] | undefined): SyntaxHooks | undefined {
	if (!syntax?.length) {
		return undefined;
	}

	for (const item of syntax) {
		// Every syntax plugin has hooks for one of these.
		if (typeof (item?.[INLINE_MATH] ?? item?.[DIRECTIVE] ?? item?.rawHtml ?? item?.emphasis) !== 'object') {
			throw new TypeError(
				'picomark: `syntax` takes only picomark syntax plugins, such as `math()`, not document or unified plugins',
			);
		}
	}

	return Object.assign({}, ...syntax);
}
