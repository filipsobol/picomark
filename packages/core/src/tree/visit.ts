import { describe } from '../common/describe.ts';
import {
	TYPES,
	ROOT,
	LIST,
	ITEM,
	HEADING,
	CODE,
	HTML,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	INLINE_CODE,
	INLINE_MATH,
	MATH,
	DIRECTIVE,
	LINK,
	IMAGE,
	IMAGE_REF,
	YAML,
	TOML,
	ORDERED,
	NO_START,
	phrasingKind,
	containerKind,
	SPREAD,
	LOOSE,
	UNCHECKED,
	CHECKED,
	NEWLINE,
} from './arena.ts';
import { buildPending } from './build.ts';
import { checkDepth, checkField, checkStart, checkedFlag, fromMdast, setAlt, setAttribute } from './mdast-insert.ts';
import { VIEW_ID, article, fields, nodeData, textContent, toMdastNode } from './mdast.ts';
import type { Tree, Position, NodeType } from './arena.ts';
import type { Document } from './build.ts';
import type { Content, MdastNode } from './mdast.ts';

/**
 * A read-only view of one node, which plugins get instead of the node itself. It has the fields of the mdast node, such
 * as `type`, `children`, `position`, `data`, `depth`, `url` or `value`; arrays are frozen. Change it through `ctx`. A
 * view can only be used while plugins run, and not after its node was removed or replaced.
 */
export type NodeView = {
	readonly type: NodeType;
	readonly children: readonly NodeView[];
	readonly position: Position | undefined;
	readonly data: { hName?: string; hProperties?: Record<string, unknown>; directiveLabel?: boolean } | undefined;
	readonly [field: string]: unknown;
};

/** A plugin function that runs for each node of one type, with a view of the node and the context. */
export type Visitor = (node: NodeView, ctx: Context) => void;

/**
 * A picomark plugin: a `name`, optional `before` and `after` hooks, and visitors named after mdast node types, such as
 * `heading` or `link`. For each node, the visitors of all plugins run in plugin order. Nodes that plugins insert are
 * visited in the next pass, up to 100 passes. Hooks and visitors must be synchronous.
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
	before?: (root: NodeView, ctx: Context) => void;
	/** Runs with the root after the walk finishes. */
	after?: (root: NodeView, ctx: Context) => void;
} & { [type in NodeType]?: Visitor };

/**
 * What plugin hooks and visitors get as `ctx`: the source, ways to read the tree, and all edits. Edits apply
 * immediately. Inserted nodes are visited in the next pass, and removed nodes are skipped.
 */
export type Context = {
	/**
	 * The text that `position` offsets point into: the Markdown without a byte order mark, or the HTML for
	 * `htmlToMarkdown`. It's empty in `@picomark/browser/html`.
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
	descendants<T extends NodeType = NodeType>(
		node: NodeView,
		type?: T,
	): IterableIterator<NodeView & { readonly type: T }>;
	/** Returns the plain text of `node` and its descendants, like mdast-util-to-string. */
	textContent(node: NodeView): string;
	/** Replaces `node` with `content`. Throws for the root. */
	replace(node: NodeView, content: Content | Content[]): void;
	/** Removes `node` and its descendants. Throws for the root. */
	remove(node: NodeView): void;
	/** Inserts `content` right before `node`. Throws for the root. */
	insertBefore(node: NodeView, content: Content | Content[]): void;
	/** Inserts `content` right after `node`. Throws for the root. */
	insertAfter(node: NodeView, content: Content | Content[]): void;
	/**
	 * Updates a field: `value`, `url`, `title`, `alt`, `lang`, `meta`, `depth`, `checked`, `start`, or `name`
	 * and `attributes` of a directive. Throws if the node type doesn't have the field or the value doesn't fit it. Replace
	 * the node for other changes.
	 *
	 * ```ts
	 * ctx.set(node, 'url', String(node.url).replace(/^http:/, 'https:'));
	 * ```
	 */
	set(node: NodeView, field: string, value: unknown): void;
	/**
	 * Sets an HTML attribute on the node's element, as `data.hProperties` does in mdast. `null` or `false` removes it,
	 * even one that picomark renders itself, such as `href`. Names are HTML attribute names; hast names such as
	 * `className` work too, and `toMdast` and `toHast` keep them as given. Throws for nodes without an element, such as
	 * `text`, `html` and `definition`.
	 */
	setAttribute(node: NodeView, name: string, value: string | number | boolean | string[] | null): void;
};

const FINISHED =
	'picomark: node views and the context can only be used while plugins run on their own document, not after toHtml returns';
const MAX_PASSES = 100;
// After two passes, the tree may grow by this many nodes plus this many times its size: a visitor that always replaces a
// node with two of its type would run out of memory long before the last pass.
const BASE_GROWTH = 1_000_000;
const MAX_GROWTH = 2;
const BASE_READS = 10_000_000;
const READS_PER_CHARACTER = 20;
// What plugins add counts this much less toward the output limit, which lets it write 8 times its size: attributes added
// to each reference would otherwise pay for writing its long URL again.
const ADDED_OUTPUT_DIVISOR = 16;
const FIELDS = [
	'value',
	'depth',
	'url',
	'title',
	'alt',
	'lang',
	'meta',
	'ordered',
	'start',
	'spread',
	'checked',
	'align',
	'identifier',
	'label',
	'referenceType',
	'name',
	'attributes',
];
const NO_ELEMENT = new Set([ROOT, TEXT, HTML, DEFINITION, FOOTNOTE, YAML, TOML]);

const SETTABLE = new Map<string, readonly number[]>([
	['value', [TEXT, INLINE_CODE, HTML, CODE, INLINE_MATH, MATH, YAML, TOML]],
	['url', [LINK, IMAGE, DEFINITION]],
	['title', [LINK, IMAGE, DEFINITION]],
	['lang', [CODE]],
	['meta', [CODE, MATH]],
	['alt', [IMAGE, IMAGE_REF]],
	['name', [DIRECTIVE]],
	['attributes', [DIRECTIVE]],
	['depth', [HEADING]],
	['checked', [ITEM]],
	['start', [LIST]],
]);

class View {
	readonly [VIEW_ID]: number;
	readonly #walk: Walk;
	// The node's fields, so repeated reads build and copy them once. `set` clears them.
	#fields: MdastNode | undefined = undefined;

	constructor(walk: Walk, n: number) {
		this[VIEW_ID] = n;
		this.#walk = walk;
	}

	static forget(view: View): void {
		view.#fields = undefined;
	}

	get type(): NodeType {
		return TYPES[this.#walk.tree.kind(this.#walk.check(this))];
	}

	get children(): readonly NodeView[] {
		const walk = this.#walk;
		const tree = walk.tree;
		const n = walk.check(this);
		const known = walk.children?.get(n);

		if (known) {
			return known;
		}

		const kind = tree.kind(n);
		const children: NodeView[] = [];

		if (kind === IMAGE || kind === IMAGE_REF) {
			return Object.freeze(children);
		}

		// Only the node's own content: its children build theirs when read.
		if (tree.pending(n)) {
			walk.expand(n);
		}

		for (let child = tree.first(n); child; child = tree.next(child)) {
			children.push(walk.view(child) as unknown as NodeView);
		}

		walk.read(children.length >> 3);

		if (children.length) {
			(walk.children ??= new Map()).set(n, children);
		}

		return Object.freeze(children);
	}

	get position(): Position | undefined {
		const n = this.#walk.check(this);

		return this.#walk.positions ? this.#walk.tree.position(n) : undefined;
	}

	get data(): NodeView['data'] {
		return nodeData(this.#walk.tree, this.#walk.check(this));
	}

	static {
		for (const name of FIELDS) {
			Object.defineProperty(View.prototype, name, {
				get(this: View) {
					return this.field(name);
				},
				configurable: true,
			});
		}
	}

	private field(name: string): unknown {
		const n = this.#walk.check(this);

		if (this.#fields === undefined) {
			this.#fields = { type: '' };
			fields(this.#walk.tree, n, this.#fields);
			Object.freeze(this.#fields.align);
			Object.freeze(this.#fields.attributes);
		}

		return this.#fields[name];
	}

	toJSON(): MdastNode {
		return toMdastNode(this.#walk.tree, this.#walk.expand(this.#walk.check(this)), this.#walk.positions);
	}
}

class Walk {
	readonly tree: Tree;
	readonly positions: boolean;
	private readonly document: Document;
	private readonly views: (View | undefined)[];
	// The `children` that plugins read, by node, until they change: reading the siblings of every node would take
	// quadratic time.
	children: Map<number, readonly NodeView[]> | undefined;
	private readonly handlers: ({ plugin: Plugin; visit: Visitor }[] | undefined)[] = [];
	// Roots of subtrees inserted during the current pass, visited in the next.
	private inserted: number[] = [];
	// Lists whose items or their children plugins changed, whose looseness is worked out again at the end.
	private readonly editedLists = new Set<number>();
	private plugin = '';
	private inserter = '';
	private done = false;
	// The weight of the document before the first edit, so plugins that only read don't walk it.
	private weightBefore: number | undefined;
	// What reads may still walk: a unit per node and per 256 characters of its value, or per 8 `children`
	// not read before. Reading the text of each of many nested nodes, or the siblings after each of many edits, would
	// take quadratic time.
	private readsLeft: number;
	private readonly context: Context;

	constructor(document: Document, positions: boolean) {
		this.document = document;
		this.positions = positions;
		this.tree = document.tree;
		this.views = new Array(document.tree.size);
		this.readsLeft = BASE_READS + READS_PER_CHARACTER * document.tree.budget.size;
		this.context = {
			source: document.tree.source,
			parent: (node) => this.parent(node),
			descendants: (node, type) => this.descendants(node, type),
			textContent: (node) => this.textContent(node),
			replace: (node, content) => this.replace(node, content),
			remove: (node) => this.remove(node),
			insertBefore: (node, content) => this.insertBefore(node, content),
			insertAfter: (node, content) => this.insertAfter(node, content),
			set: (node, field, value) => this.set(node, field, value),
			setAttribute: (node, name, value) => this.setAttribute(node, name, value),
		};
	}

	run(plugins: Plugin[]): void {
		const tree = this.tree;

		for (const plugin of plugins) {
			this.register(plugin);
		}

		// Visitors of inline nodes need them all.
		if (this.handlers.some((list, kind) => list !== undefined && (phrasingKind(kind) || kind === HTML))) {
			buildPending(this.document, this.document.root);
		}

		try {
			tree.pass = 1;
			this.hooks(plugins, 'before');

			if (this.handlers.length) {
				this.passes();
			}

			this.hooks(plugins, 'after');

			for (const list of this.editedLists) {
				this.relist(list);
			}

			// What plugins add to the tree counts as input, so the budget grows by it.
			if (this.weightBefore !== undefined) {
				const added = Math.max(0, weight(this.document, this.document.root) - this.weightBefore);

				tree.budget.grow(added, added / ADDED_OUTPUT_DIVISOR);
			}
		} finally {
			this.done = true;
			this.children = undefined;
			tree.pass = 0;
		}
	}

	private register(plugin: Plugin): void {
		if (!plugin || typeof plugin !== 'object' || typeof plugin.name !== 'string') {
			throw new TypeError('picomark: a plugin must be an object with a `name`, got ' + describe(plugin));
		}

		for (const key of Object.keys(plugin)) {
			if (key !== 'name' && key !== 'before' && key !== 'after' && !TYPES.includes(key as NodeType)) {
				throw new TypeError(
					`picomark: plugin ${plugin.name} has an unknown key ${describe(key)}; keys must be \`name\`, \`before\`, \`after\` or mdast node types`,
				);
			}
		}

		// Property reads rather than own keys, so that methods of class instances count.
		for (const key of ['before', 'after', ...TYPES] as const) {
			const visit = plugin[key];

			if (visit === undefined) {
				continue;
			}

			if (typeof visit !== 'function') {
				throw new TypeError(
					`picomark: plugin ${plugin.name}: \`${key}\` must be a function, got ${describe(visit)}`,
				);
			}

			if (key !== 'before' && key !== 'after') {
				(this.handlers[TYPES.indexOf(key)] ??= []).push({ plugin, visit });
			}
		}
	}

	private hooks(plugins: Plugin[], name: 'before' | 'after'): void {
		for (const plugin of plugins) {
			const hook = plugin[name];

			if (hook) {
				this.call(plugin, hook, this.document.root, name);
			}
		}
	}

	private passes(): void {
		const tree = this.tree;

		let maxSize = Infinity;

		this.visit(this.document.root);

		for (let pass = 2; this.inserted.length; pass++) {
			if (pass === 3) {
				maxSize = BASE_GROWTH + (1 + MAX_GROWTH) * tree.size;
			}

			tree.pass = pass;

			const roots = this.inserted;

			this.inserted = [];

			for (const root of roots) {
				if (pass > MAX_PASSES || tree.size > maxSize) {
					throw new Error(
						`picomark: plugins still inserted nodes after ${pass - 1} passes; last inserted by ${this.inserter}. ` +
							'A visitor that replaces a node with a node of the same type needs to stop, for example by checking a field.',
					);
				}

				// A root inside another subtree inserted in the same pass is visited with it.
				if (!tree.removed(root) && tree.born(tree.parent(root)) !== tree.born(root)) {
					this.visit(root);
				}
			}
		}
	}

	private call(plugin: Plugin, hook: Visitor, n: number, name: string = TYPES[this.tree.kind(n)]): void {
		this.plugin = plugin.name;

		const result: unknown = hook.call(plugin, this.view(n) as unknown as NodeView, this.context);

		// Edits after an `await` would come after serializing, and fail on the finished walk.
		if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') {
			throw new TypeError(
				`picomark: plugin ${plugin.name} returned a promise from \`${name}\`; hooks must be synchronous`,
			);
		}
	}

	// Nodes inserted in this pass wait for the next; removed nodes are skipped.
	private visit(root: number): void {
		const tree = this.tree;
		const pass = tree.pass;
		let enter = true;

		// Removed nodes keep their links, so the walk continues after them.
		for (let n = root; n; n = tree.following(n, root, enter)) {
			const kind = tree.kind(n);
			const list = tree.born(n) === pass ? undefined : this.handlers[kind];

			for (let i = 0; list && i < list.length && !tree.removed(n); i++) {
				this.call(list[i].plugin, list[i].visit, n);
			}

			// Image descriptions are the `alt` field.
			enter = tree.born(n) !== pass && !tree.removed(n) && kind !== IMAGE && kind !== IMAGE_REF;
		}
	}

	read(units: number): void {
		this.readsLeft -= units;

		if (this.readsLeft < 0) {
			throw new RangeError('picomark: plugins read too much of the document');
		}
	}

	expand(n: number): number {
		for (let node = n; node; node = this.tree.following(node, n, true)) {
			this.read(1 + (this.tree.value(node).length >> 8));
		}

		buildPending(this.document, n, this.weightBefore === undefined ? undefined : this.rebase);

		return n;
	}

	// Inline content can weigh more or less built than as text, which isn't the plugin's to add, so the weight before
	// the first edit moves by the difference.
	private readonly rebase = (block: number, length: number): void => {
		let built = 0;

		for (let child = this.tree.first(block); child; child = this.tree.next(child)) {
			built += weight(this.document, child);
		}

		this.weightBefore! += built - length;
	};

	view(n: number): View {
		return (this.views[n] ??= new View(this, n));
	}

	check(view: unknown): number {
		if (!(view instanceof View)) {
			throw new TypeError(
				'picomark: nodes passed to the context must be node views from a visitor, got ' + describe(view),
			);
		}

		const n = view[VIEW_ID];

		if (this.done || this.views[n] !== view) {
			throw new Error(FINISHED);
		}

		if (this.tree.removed(n)) {
			throw new Error(
				`picomark: this ${TYPES[this.tree.kind(n)]} node was removed or replaced, or is inside a removed node; its view can no longer be used`,
			);
		}

		return n;
	}

	private target(view: NodeView, action: string): number {
		const n = this.check(view);

		if (n === this.document.root) {
			throw new Error(`picomark: can't ${action} the root`);
		}

		this.weigh();

		return n;
	}

	private weigh(): void {
		this.weightBefore ??= weight(this.document, this.document.root);
	}

	parent(node: NodeView): NodeView | null {
		const n = this.check(node);

		return n === this.document.root ? null : (this.view(this.tree.parent(n)) as unknown as NodeView);
	}

	descendants<T extends NodeType>(
		node: NodeView,
		type: T | undefined,
	): IterableIterator<NodeView & { readonly type: T }> {
		const root = this.check(node);
		const tree = this.tree;
		const kind = type === undefined ? -1 : TYPES.indexOf(type);

		if (kind === -1 && type !== undefined) {
			throw new TypeError('picomark: `descendants` takes an mdast node type, got ' + describe(type));
		}

		// Inline content parsed from Markdown holds no blocks, so finding blocks needn't build it.
		if (kind === -1 || kind === HTML || phrasingKind(kind)) {
			this.expand(root);
		}

		const found: number[] = [];
		// Also the root's.
		const next = (n: number) => tree.following(n, root, tree.kind(n) !== IMAGE && tree.kind(n) !== IMAGE_REF);

		for (let n = next(root); n; n = next(n)) {
			this.read(1);

			if (kind === -1 || tree.kind(n) === kind) {
				found.push(n);
			}
		}

		return this.alive(found) as IterableIterator<NodeView & { readonly type: T }>;
	}

	// A generator, so that nodes removed after the call are skipped.
	private *alive(nodes: number[]): Generator<NodeView> {
		for (const n of nodes) {
			if (this.done) {
				throw new Error(FINISHED);
			}

			if (!this.tree.removed(n)) {
				yield this.view(n) as unknown as NodeView;
			}
		}
	}

	textContent(node: NodeView): string {
		return textContent(this.tree, this.expand(this.check(node)));
	}

	replace(node: NodeView, content: Content | Content[]): void {
		const n = this.target(node, 'replace');
		const tree = this.tree;

		this.place(tree.parent(n), tree.prev(n), n, content);
		this.unlink(n);
	}

	remove(node: NodeView): void {
		this.unlink(this.target(node, 'remove'));
	}

	insertBefore(node: NodeView, content: Content | Content[]): void {
		const n = this.target(node, 'insert before');
		const tree = this.tree;

		this.place(tree.parent(n), tree.prev(n), n, content);
	}

	insertAfter(node: NodeView, content: Content | Content[]): void {
		const n = this.target(node, 'insert after');
		const tree = this.tree;

		this.place(tree.parent(n), n, tree.next(n), content);
	}

	set(node: NodeView, field: string, value: unknown): void {
		const n = this.check(node);
		const kind = this.tree.kind(n);

		this.weigh();

		// The only edit that changes the fields of an existing node.
		View.forget(node as unknown as View);

		if (!SETTABLE.get(field)?.includes(kind)) {
			throw new TypeError(
				`picomark: \`${field}\` can't be set on ${article(TYPES[kind])} node; settable fields are \`value\` (text, inlineCode, html, code, inlineMath, math, yaml, toml), ` +
					'`url` and `title` (link, image, definition), `alt` (image, imageReference), `lang` (code), `meta` (code, math), `depth` (heading), ' +
					'`checked` (listItem), `start` (ordered list), `name` and `attributes` (containerDirective). Replace the node for other changes.',
			);
		}

		setField(this.tree, n, field, value);

		// A changed definition invalidates the definition maps and pending inline content.
		if (kind === DEFINITION) {
			this.document.stale = true;
		}
	}

	setAttribute(node: NodeView, name: string, value: string | number | boolean | string[] | null): void {
		const n = this.check(node);
		const kind = this.tree.kind(n);

		if (NO_ELEMENT.has(kind)) {
			throw new TypeError(
				`picomark: ${article(TYPES[kind])} node has no element to set attribute ${describe(name)} on`,
			);
		}

		this.weigh();
		setAttribute(this.tree, n, name, value);
	}

	private build(content: Content | Content[], parentKind: number): number[] {
		return fromMdast(this.document, content, parentKind, (view) => {
			// Spreading a view copies only its id, not its fields, which are getters.
			if (!(view instanceof View)) {
				throw new TypeError(
					"picomark: content can't be a spread node view; pass the view itself or a plain mdast node",
				);
			}

			return this.expand(this.check(view));
		});
	}

	private place(parent: number, prev: number, next: number, content: Content | Content[]): void {
		const tree = this.tree;
		const roots = this.build(content, tree.kind(parent));

		let before = prev;

		for (const root of roots) {
			tree.link(parent, before, next, root);
			before = root;
			this.inserted.push(root);
		}

		if (roots.length) {
			this.inserter = this.plugin;
		}

		this.edited(parent);
	}

	private edited(parent: number): void {
		this.children?.delete(parent);

		const tree = this.tree;
		const list = tree.kind(parent) === ITEM ? tree.parent(parent) : parent;

		if (tree.kind(list) === LIST) {
			this.editedLists.add(list);
		}
	}

	// Like remark-rehype, an edited list is loose when it or one of its items is spread.
	private relist(list: number): void {
		const tree = this.tree;
		let loose = (tree.flags(list) & SPREAD) !== 0;

		for (let item = tree.first(list); item && !loose; item = tree.next(item)) {
			loose = tree.kind(item) === ITEM && (tree.flags(item) & SPREAD) !== 0;
		}

		tree.setFlags(list, loose ? tree.flags(list) | LOOSE : tree.flags(list) & ~LOOSE);
	}

	private unlink(n: number): void {
		const tree = this.tree;
		const kind = tree.kind(n);

		// Definitions may be inside removed blocks; inline nodes hold none.
		if (kind === DEFINITION || containerKind(kind)) {
			this.document.stale = true;
		}

		this.edited(tree.parent(n));
		tree.unlink(n);
	}
}

function setField(tree: Tree, n: number, field: string, value: unknown): void {
	const flags = tree.flags(n);
	const type = TYPES[tree.kind(n)];

	switch (field) {
		case 'value':
		case 'url':
			checkField(typeof value === 'string', type, field, value, 'a string');
			tree.setValue(n, value);

			if (type === 'code') {
				tree.setFlags(n, value ? tree.flags(n) | NEWLINE : tree.flags(n) & ~NEWLINE);
			}

			break;
		case 'title':
		case 'lang':
		case 'meta':
			checkField(value === null || typeof value === 'string', type, field, value, 'a string or null');
			(field === 'meta' ? tree.labels : tree.extras)[n] = value;
			break;
		case 'alt':
			checkField(typeof value === 'string', type, field, value, 'a string');
			setAlt(tree, n, value);
			break;
		case 'name':
		case 'attributes': {
			const syntax = tree.syntax![DIRECTIVE]!;

			tree.setValue(n, syntax.value({ ...syntax.fields(tree.value(n)), [field]: value }));
			break;
		}
		case 'depth':
			tree.setFlags(n, checkDepth(value));
			break;
		case 'checked':
			checkField(value === null || typeof value === 'boolean', type, field, value, 'a boolean or null');
			tree.setFlags(n, (flags & ~(CHECKED | UNCHECKED)) | checkedFlag(value));
			break;
		case 'start':
			if (!(flags & ORDERED)) {
				throw new TypeError('picomark: only ordered lists have a `start`');
			}

			tree.setNumber(n, checkStart(value) ?? NO_START);
	}
}

export function runPlugins(document: Document, plugins: Plugin[] | undefined, positions = true): void {
	if (plugins?.length) {
		new Walk(document, positions).run(plugins);
	}
}

// The characters of the strings of the nodes in the subtree of `root`, plus one per node. Pending inline content counts
// as the text it's parsed from.
function weight(document: Document, root: number): number {
	const { tree, lazy } = document;
	const { insertedLabels, hNames, attributes } = tree;
	let sum = 0;

	for (let n = root; n; n = tree.following(n, root, true)) {
		const pending = tree.pending(n);
		const own = attributes?.get(n);

		sum +=
			1 +
			tree.value(n).length +
			(tree.extra(n)?.length ?? 0) +
			(tree.label(n)?.length ?? 0) +
			(insertedLabels?.get(n)?.length ?? 0) +
			(hNames?.get(n)?.length ?? 0) +
			(pending ? lazy!.blocks.textLength(pending) : 0);

		if (own) {
			for (const [name, value] of own) {
				sum += name.length + String(value).length;
			}
		}
	}

	return sum;
}
