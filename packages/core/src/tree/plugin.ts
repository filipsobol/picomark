import type { NodeType, Position } from './arena.ts';
import type { Content } from './mdast.ts';

/**
 * A read-only view of one node, which plugins get instead of the node itself. It has the fields of the mdast node, such
 * as `depth`, `url` or `value`; arrays and `data` are frozen. TypeScript knows the fields once it knows the type: in a
 * visitor, in `NodeView<'heading'>`, or after checking `node.type` (not `'url' in node`, which is always true). Change a
 * node through `ctx`. A view can only be used while plugins run, and not after its node was removed or replaced.
 */
export type NodeView<T extends NodeType = NodeType> = T extends NodeType ? BaseView<T> & FieldsOf<T> : never;

type BaseView<T extends NodeType> = {
	readonly type: T;
	readonly children: readonly NodeView[];
	readonly position: Position | undefined;
	readonly data:
		| {
				readonly hName?: string;
				readonly hProperties?: Readonly<Record<string, unknown>>;
				readonly directiveLabel?: boolean;
		  }
		| undefined;
};

type FieldsOf<T extends NodeType> = T extends PlainType ? unknown : Readonly<Fields[Exclude<T, PlainType>]>;
type Literal = { value: string };
type Resource = { url: string; title: string | null };
type Association = { identifier: string; label: string | undefined };
type Reference = Association & { referenceType: 'shortcut' | 'collapsed' | 'full' };
type Fields = {
	text: Literal;
	inlineCode: Literal;
	inlineMath: Literal;
	html: Literal;
	raw: Literal;
	yaml: Literal;
	toml: Literal;
	code: Literal & { lang: string | null; meta: string | null };
	math: Literal & { meta: string | null };
	heading: { depth: 1 | 2 | 3 | 4 | 5 | 6 };
	list: { ordered: boolean; start: number | null; spread: boolean };
	listItem: { spread: boolean; checked: boolean | null };
	table: { align: readonly ('left' | 'center' | 'right' | null)[] | undefined };
	link: Resource;
	image: Resource & { alt: string | undefined };
	definition: Resource & Association;
	linkReference: Reference;
	imageReference: Reference & { alt: string | undefined };
	footnoteDefinition: Association;
	footnoteReference: Association;
	containerDirective: { name: string; attributes: Readonly<Record<string, string>> };
};

/** A plugin function that runs for each node of one type, with a view of the node and the context. */
export type Visitor<T extends NodeType = NodeType> = (node: NodeView<T>, ctx: Context) => void;

/**
 * A picomark plugin: a `name`, optional `before` and `after` hooks, and visitors named after mdast node types, such as
 * `heading` or `link`. A `raw` visitor gets HTML that plugins inserted. For each node, the visitors of all plugins run in
 * plugin order. Nodes that plugins insert are visited in the next pass, up to 100 passes. Hooks and visitors must be
 * synchronous.
 *
 * ```ts
 * const headingIds: Plugin = {
 * 	name: 'heading-ids',
 * 	heading(node, ctx) {
 * 		ctx.setAttribute(node, 'id', ctx.textContent(node).toLowerCase().replaceAll(' ', '-'));
 * 	},
 * };
 * ```
 */
export type Plugin = {
	/** The name of the plugin, used in error messages. */
	name: string;
	/** Runs with the root before the walk starts. */
	before?: (root: NodeView<'root'>, ctx: Context) => void;
	/** Runs with the root after the walk finishes. */
	after?: (root: NodeView<'root'>, ctx: Context) => void;
} & { [T in NodeType]?: Visitor<T> };

/**
 * What plugin hooks and visitors get as `ctx`: the source, ways to read the tree, and all edits. Edits apply
 * immediately. Inserted nodes are visited in the next pass, and removed nodes are skipped.
 */
export type Context = {
	/**
	 * The text that `position` offsets point into: the Markdown without a byte order mark and with U+FFFD instead of NUL,
	 * or the HTML for `htmlToMarkdown`. It's empty in `@picomark/browser/html`.
	 */
	readonly source: string;
	/** Returns the parent of `node`, or `null` for the root. */
	parent(node: NodeView): NodeView | null;
	/**
	 * Iterates over the descendants of `node` in document order, or only those of `type`. Like `children`, it leaves
	 * out what's inside image descriptions. The nodes are collected when you call it, so you can edit the tree in the
	 * loop: nodes inserted while iterating aren't yielded, and nodes removed before their turn are skipped.
	 *
	 * ```ts
	 * for (const link of ctx.descendants(root, 'link')) {
	 * 	ctx.setAttribute(link, 'rel', 'nofollow');
	 * }
	 * ```
	 */
	descendants<T extends NodeType = NodeType>(node: NodeView, type?: T): IterableIterator<NodeView<T>>;
	/** Returns the definition that a `linkReference` or `imageReference` refers to, or `null`. */
	definition(reference: NodeView<'linkReference' | 'imageReference'>): NodeView<'definition'> | null;
	/** Returns the plain text of `node` and its descendants, like mdast-util-to-string. */
	textContent(node: NodeView): string;
	/** Replaces `node` with `content`. Throws for the root. */
	replace(node: NodeView, content: Content | readonly Content[]): void;
	/** Removes `node` and its descendants. Throws for the root. */
	remove(node: NodeView): void;
	/** Inserts `content` right before `node`. Throws for the root. */
	insertBefore(node: NodeView, content: Content | readonly Content[]): void;
	/** Inserts `content` right after `node`. Throws for the root. */
	insertAfter(node: NodeView, content: Content | readonly Content[]): void;
	/** Inserts `content` before the children of `node`, which may have none. Throws for nodes that can't have children. */
	prepend(node: NodeView, content: Content | readonly Content[]): void;
	/** Inserts `content` after the children of `node`, which may have none. Throws for nodes that can't have children. */
	append(node: NodeView, content: Content | readonly Content[]): void;
	/**
	 * Updates a field: `value`, `url`, `title`, `alt`, `lang`, `meta`, `depth`, `checked`, `start`, or `name` and
	 * `attributes` of a directive. `hName` sets the HTML element the node renders as, as `data.hName` does in mdast.
	 * Throws if the node type doesn't have the field or the value doesn't fit it, and for `raw` nodes. Replace the node for
	 * other changes.
	 *
	 * ```ts
	 * ctx.set(link, 'url', link.url.replace(/^http:/, 'https:'));
	 * ```
	 */
	set<F extends keyof SettableFields>(node: NodeView, field: F, value: SettableFields[F]): void;
	/**
	 * Sets an HTML attribute on the node's element, as `data.hProperties` does in mdast. `null` or `false` removes it,
	 * even one that picomark renders itself, such as `href`. Names are HTML attribute names; hast names such as
	 * `className` work too, and `markdownToMdast` and `markdownToHast` keep them as given. Throws for nodes without an
	 * element, such as `text`, `html`, `raw` and `definition`.
	 */
	setAttribute(
		node: NodeView,
		name: string,
		value: string | number | boolean | readonly (string | number)[] | null,
	): void;
	/**
	 * Returns an attribute as a plugin set it, by its HTML or hast name, `false` if one removed it, or `undefined`. Leaves
	 * out those that picomark renders itself, such as `href`.
	 */
	getAttribute(node: NodeView, name: string): string | number | boolean | readonly (string | number)[] | undefined;
};

// Only for the modules in core, not public.

// The types without fields of their own.
export type PlainType =
	| 'root'
	| 'blockquote'
	| 'paragraph'
	| 'thematicBreak'
	| 'tableRow'
	| 'tableCell'
	| 'emphasis'
	| 'strong'
	| 'delete'
	| 'break';

// The names of all fields of views.
export type FieldName = { [T in keyof Fields]: keyof Fields[T] }[keyof Fields];

// What `ctx.set` can change, on nodes that have the field.
export type SettableFields = {
	value: string;
	url: string;
	title: string | null;
	alt: string;
	lang: string | null;
	meta: string | null;
	depth: number;
	checked: boolean | null;
	start: number | null;
	name: string;
	attributes: Readonly<Record<string, unknown>>;
	hName: string;
};
