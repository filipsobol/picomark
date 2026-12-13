import { attributeName } from '../common/attributes.ts';
import { describe } from '../common/describe.ts';
import { normalizeLabel } from '../syntax/link.ts';
import {
	TYPES,
	LIST,
	ITEM,
	ROW,
	CELL,
	HTML,
	DEFINITION,
	IMAGE,
	IMAGE_REF,
	LINK_REF,
	phrasingKind,
	containerKind,
	definitionKind,
	hasChildren,
	SPREAD,
	LOOSE,
} from './arena.ts';
import { buildPending } from './build.ts';
import { fromMdast, setAttribute } from './mdast-insert.ts';
import {
	VIEW_ID,
	article,
	dataUnits,
	fields,
	indexDefinitions,
	nodeData,
	own,
	textContent,
	toMdastNode,
} from './mdast.ts';
import { NO_ELEMENT, setField } from './set-field.ts';
import { childrenWeight, fieldsWeight, weight } from './weight.ts';
import type { AttributeValue } from '../common/attributes.ts';
import type { NodeType, Position, Tree } from './arena.ts';
import type { Document } from './build.ts';
import type { Content, MdastNode } from './mdast.ts';
import type { Context, NodeView, Plugin, Visitor } from './plugin.ts';

const FINISHED =
	'picomark: node views and the context can only be used while plugins run on their own document, not after the conversion returns';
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

class View {
	readonly [VIEW_ID]: number;
	readonly #walk: Walk;
	// The node's fields and `data`, so repeated reads build and copy them once.
	#fields: MdastNode | undefined = undefined;
	// The strings plugins set since `#fields` was last read.
	#edited: Map<string, string> | undefined = undefined;
	#data: NodeView['data'] = undefined;

	constructor(walk: Walk, n: number) {
		this[VIEW_ID] = n;
		this.#walk = walk;
	}

	// Keeps the other fields, as copying a long one again after each edit would take quadratic time.
	static update(view: View, field: string, value: unknown): void {
		if (field === 'hName') {
			view.#data = undefined;
		} else if (field === 'name' || field === 'attributes') {
			// Directives change the attributes they're given.
			view.#fields = undefined;
		} else if (view.#fields !== undefined) {
			if (typeof value === 'string') {
				(view.#edited ??= new Map()).set(field, value);
			} else {
				view.#fields[field] = value;
				view.#edited?.delete(field);
			}
		}
	}

	static forgetData(view: View): void {
		view.#data = undefined;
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
		const walk = this.#walk;
		const n = walk.check(this);

		if (this.#data === undefined) {
			const data = nodeData(walk.tree, n);

			if (data === undefined) {
				return undefined;
			}

			// A plugin can read it after each of many edits.
			walk.read(dataUnits(walk.tree, n));
			Object.values(data.hProperties ?? {}).forEach((value) => Object.freeze(value));
			Object.freeze(data.hProperties);
			this.#data = Object.freeze(data);
		}

		return this.#data;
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

		const edited = this.#edited?.get(name);

		// Compared and copied (it may be a slice of the source) when read rather than when set, as a plugin can set a long
		// string many times. Comparing is much faster than copying.
		if (edited !== undefined) {
			this.#walk.read(edited.length >> 12);

			if (edited !== this.#fields[name]) {
				this.#walk.read(edited.length >> 8);
				this.#fields[name] = own(edited);
			}

			this.#edited!.delete(name);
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
	// What edits added to the weight of the tree, less what they removed.
	private added = 0;
	// What reads may still walk: a unit per node and per 256 characters of its value, per 8 `children` not read before, or
	// for what `data` copies (see `dataUnits`). Reading the text of each of many nested nodes, or the siblings after
	// each of many edits, would take quadratic time.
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
			definition: (reference) => this.definition(reference),
			textContent: (node) => this.textContent(node),
			replace: (node, content) => this.replace(node, content),
			remove: (node) => this.remove(node),
			insertBefore: (node, content) => this.insertBefore(node, content),
			insertAfter: (node, content) => this.insertAfter(node, content),
			prepend: (node, content) => this.prepend(node, content),
			append: (node, content) => this.append(node, content),
			set: (node, field, value) => this.set(node, field, value),
			setAttribute: (node, name, value) => this.setAttribute(node, name, value),
			getAttribute: (node, name) => this.getAttribute(node, name),
		};
	}

	run(plugins: Plugin[]): void {
		const tree = this.tree;

		for (const plugin of plugins) {
			this.register(plugin);
		}

		// Visitors of inline nodes need them all.
		if (this.handlers.some((list, kind) => list !== undefined && inTextKind(kind))) {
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
			const added = Math.max(0, this.added);

			tree.budget.grow(added, added / ADDED_OUTPUT_DIVISOR);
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
				(this.handlers[TYPES.indexOf(key)] ??= []).push({ plugin, visit: visit as Visitor });
			}
		}
	}

	private hooks(plugins: Plugin[], name: 'before' | 'after'): void {
		for (const plugin of plugins) {
			const hook = plugin[name];

			if (hook) {
				this.call(plugin, hook as Visitor, this.document.root, name);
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

		buildPending(this.document, n);

		return n;
	}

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

		return n;
	}

	parent(node: NodeView): NodeView | null {
		const n = this.check(node);

		return n === this.document.root ? null : (this.view(this.tree.parent(n)) as unknown as NodeView);
	}

	descendants<T extends NodeType>(node: NodeView, type: T | undefined): IterableIterator<NodeView<T>> {
		const root = this.check(node);
		const tree = this.tree;
		const kind = type === undefined ? -1 : TYPES.indexOf(type);

		if (kind === -1 && type !== undefined) {
			throw new TypeError('picomark: `descendants` takes an mdast node type, got ' + describe(type));
		}

		// Inline content parsed from Markdown holds no blocks, so finding blocks needn't build it.
		if (kind === -1 || inTextKind(kind)) {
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

		return this.alive(found) as IterableIterator<NodeView<T>>;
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

	definition(reference: NodeView): NodeView<'definition'> | null {
		const n = this.check(reference);
		const { document, tree } = this;
		const kind = tree.kind(n);

		if (kind !== LINK_REF && kind !== IMAGE_REF) {
			throw new TypeError(`picomark: ${article(TYPES[kind])} node has no definition`);
		}

		if (document.stale) {
			// Pending content would render with the parsed definitions, and this clears `stale`.
			buildPending(document, document.root);
			this.read(indexDefinitions(document));
		}

		const definition = document.definitions.get(normalizeLabel(tree.label(n)!));

		return definition === undefined ? null : (this.view(definition) as unknown as NodeView<'definition'>);
	}

	textContent(node: NodeView): string {
		return textContent(this.tree, this.expand(this.check(node)));
	}

	replace(node: NodeView, content: Content | readonly Content[]): void {
		const n = this.target(node, 'replace');
		const tree = this.tree;

		this.place(tree.parent(n), tree.prev(n), n, content);
		this.unlink(n);
	}

	remove(node: NodeView): void {
		this.unlink(this.target(node, 'remove'));
	}

	insertBefore(node: NodeView, content: Content | readonly Content[]): void {
		const n = this.target(node, 'insert before');
		const tree = this.tree;

		this.place(tree.parent(n), tree.prev(n), n, content);
	}

	insertAfter(node: NodeView, content: Content | readonly Content[]): void {
		const n = this.target(node, 'insert after');
		const tree = this.tree;

		this.place(tree.parent(n), n, tree.next(n), content);
	}

	prepend(node: NodeView, content: Content | readonly Content[]): void {
		const n = this.container(node);

		this.place(n, 0, this.tree.first(n), content);
	}

	append(node: NodeView, content: Content | readonly Content[]): void {
		const n = this.container(node);

		this.place(n, this.tree.last(n), 0, content);
	}

	private container(node: NodeView): number {
		const n = this.check(node);
		const kind = this.tree.kind(n);

		if (!hasChildren(kind)) {
			throw new TypeError(`picomark: ${article(TYPES[kind])} node can't have children`);
		}

		return this.tree.pending(n) ? this.expand(n) : n;
	}

	set(node: NodeView, field: string, value: unknown): void {
		const n = this.check(node);
		const kind = this.tree.kind(n);

		// Only what the edit can change, as the rest of the node can be long. `alt` is in children.
		const measure = field === 'alt' ? childrenWeight : fieldsWeight;
		const before = measure(this.document, n);

		setField(this.tree, n, field, value);
		this.added += measure(this.document, n) - before;
		View.update(node as unknown as View, field, value);

		// Pending content renders with the parsed definitions. The definition maps stay right, as labels can't change.
		if (kind === DEFINITION && this.document.lazy !== undefined) {
			this.document.stale = true;
		}
	}

	setAttribute(node: NodeView, name: string, value: AttributeValue | null): void {
		const n = this.check(node);
		const kind = this.tree.kind(n);

		if (NO_ELEMENT.has(kind)) {
			throw new TypeError(
				`picomark: ${article(TYPES[kind])} node has no element to set attribute ${describe(name)} on`,
			);
		}

		this.added += setAttribute(this.tree, n, name, value);
		View.forgetData(node as unknown as View);
	}

	getAttribute(node: NodeView, name: string): AttributeValue | undefined {
		const n = this.check(node);
		const html = attributeName(name);

		return this.tree.attributes?.get(n)?.get(html);
	}

	private build(content: Content | readonly Content[], parentKind: number): number[] {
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

	private place(parent: number, prev: number, next: number, content: Content | readonly Content[]): void {
		const tree = this.tree;
		const roots = this.build(content, tree.kind(parent));

		let before = prev;

		for (const root of roots) {
			tree.link(parent, before, next, root);
			this.added += weight(this.document, root);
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
		const { document, tree } = this;

		// Only containers of blocks can hold definitions.
		for (let node = n; node && !document.stale; node = tree.following(node, n, containerKind(tree.kind(node)))) {
			document.stale = definitionKind(tree.kind(node));
		}

		this.added -= weight(this.document, n);
		this.edited(tree.parent(n));
		tree.unlink(n);
	}
}

// Kinds that pending content can hold.
function inTextKind(kind: number): boolean {
	return phrasingKind(kind) || kind === HTML || kind === ROW || kind === CELL;
}

export function runPlugins(document: Document, plugins: Plugin[] | undefined, positions = true): void {
	if (plugins?.length) {
		new Walk(document, positions).run(plugins);
	}
}
