import { MAX_HEADING_LEVEL } from '../syntax/shared.ts';
import {
	ROOT,
	QUOTE,
	LIST,
	ITEM,
	HEADING,
	CODE,
	HTML,
	TABLE,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	INLINE_CODE,
	LINK,
	IMAGE,
	LINK_REF,
	IMAGE_REF,
	FOOTNOTE_REF,
	YAML,
	TOML,
	TYPES,
	ORDERED,
	NO_START,
	SPREAD,
	LOOSE,
	UNCHECKED,
	CHECKED,
	NEWLINE,
	CLEAN,
	NO_ALIGN,
	NO_ALT,
	REFERENCE_TYPES,
	definitionKind,
	hasChildren,
} from './arena.ts';
import { ALIGN, ATTRIBUTE_NAMES, VIEW_ID, article, describe, itemLoose, propertyName } from './mdast.ts';
import type { Tree, AttributeValue } from './arena.ts';
import type { Document } from './build.ts';
import type { Content, MdastNode } from './mdast.ts';

const KINDS = new Map<string, number>(TYPES.map((type, kind) => [type, kind]));
const ALIGN_CODES = new Map<string | null, string>(Object.entries(ALIGN).map(([code, align]) => [align, code]));
// Tag and attribute names render as given, so they can't hold whitespace, quotes, `<`, `>`, `/`, `=` or NUL.
const HTML_NAME = /^[^\s"'<>/=\0]+$/;

// Content waiting to be built, with the node it goes into (0 for a root) and that node's kind.
type Pending = { node: Content; parent: number; kind: number };

/** Views are copied with their subtrees. `parentKind` decides whether `html` is block HTML. */
export function fromMdast(
	document: Document,
	content: Content | Content[],
	parentKind: number,
	resolveView: (view: object) => number,
): number[] {
	const tree = document.tree;
	const roots: number[] = [];
	const stack: Pending[] = [];
	const list = Array.isArray(content) ? content : [content];

	for (let i = list.length - 1; i >= 0; i--) {
		stack.push({ node: list[i], parent: 0, kind: parentKind });
	}

	while (stack.length) {
		const { node, parent, kind: outer } = stack.pop()!;
		let n: number;

		if (typeof node === 'string') {
			n = tree.make(TEXT, 0, node, null, null, -1, -1);
		} else if (typeof node === 'object' && node !== null && VIEW_ID in node) {
			const view = resolveView(node);

			if (view === document.root) {
				throw new TypeError("picomark: can't insert the root");
			}

			n = copy(document, view);
		} else {
			n = make(document, node as MdastNode, outer);
			pushChildren(stack, node as MdastNode, n, tree.kind(n));
		}

		if (parent) {
			tree.append(parent, n);
		} else {
			roots.push(n);
		}
	}

	return roots;
}

function pushChildren(stack: Pending[], node: MdastNode, n: number, kind: number): void {
	const children = node.children;

	if (!children || !hasChildren(kind)) {
		return;
	}

	checkField(Array.isArray(children), node.type, 'children', children, 'an array');

	for (let i = children.length - 1; i >= 0; i--) {
		stack.push({ node: children[i], parent: n, kind });
	}
}

function make(document: Document, node: MdastNode, parentKind: number): number {
	const kind = kindOf(node);
	const tree = document.tree;
	const n = makeKind(tree, node, kind, parentKind);
	const alt = kind === IMAGE || kind === IMAGE_REF ? optional(node, 'alt') : null;

	if (alt !== null) {
		setAlt(tree, n, alt);
	}

	if (definitionKind(kind)) {
		document.stale = true;
	}

	setData(tree, n, node.data);

	return n;
}

function kindOf(node: MdastNode): number {
	if (node === null || typeof node !== 'object' || typeof node.type !== 'string') {
		throw new TypeError('picomark: content must be mdast nodes, node views or strings, got ' + describe(node));
	}

	const kind = KINDS.get(node.type);

	if (kind === undefined || kind === ROOT) {
		throw new TypeError(
			`picomark: \`type\` must be an mdast node type other than "root", such as "paragraph" or "text", got ${describe(node.type)}`,
		);
	}

	return kind;
}

// Fields are checked before the node is made; `data` is checked after.
function makeKind(tree: Tree, node: MdastNode, kind: number, parentKind: number): number {
	switch (kind) {
		case TEXT:
		case INLINE_CODE:
		case YAML:
		case TOML:
			return tree.make(kind, 0, required(node, 'value'), null, null, -1, -1);
		case HTML: {
			const block = parentKind === ROOT || parentKind === QUOTE || parentKind === ITEM || parentKind === FOOTNOTE;

			return tree.make(HTML, block ? NEWLINE : 0, required(node, 'value'), null, null, -1, -1);
		}
		case CODE: {
			const value = required(node, 'value');

			// The label slot holds `meta`.
			return tree.make(CODE, value ? NEWLINE : 0, value, optional(node, 'lang'), optional(node, 'meta'), -1, -1);
		}
		case HEADING:
			return tree.makeNode(HEADING, checkDepth(node.depth));
		case LIST:
			return makeList(tree, node);
		case ITEM:
			return tree.makeNode(ITEM, (itemLoose(node) ? SPREAD : 0) | checkedFlag(node.checked));
		case TABLE:
			return makeTable(tree, node);
		case LINK:
			return tree.make(LINK, 0, required(node, 'url'), optional(node, 'title'), null, -1, -1);
		case IMAGE:
			return tree.make(IMAGE, NO_ALT, required(node, 'url'), optional(node, 'title'), null, -1, -1);
		case LINK_REF:
		case IMAGE_REF:
		case DEFINITION:
		case FOOTNOTE:
		case FOOTNOTE_REF:
			return makeReference(tree, node, kind);
		default:
			return tree.makeNode(kind);
	}
}

export function checkField(
	valid: boolean,
	type: string,
	field: string,
	value: unknown,
	expected: string,
): asserts valid {
	if (!valid) {
		throw new TypeError(
			`picomark: \`${field}\` of ${article(type)} node must be ${expected}, got ${describe(value)}`,
		);
	}
}

export function checkDepth(depth: unknown): number {
	const valid = Number.isInteger(depth) && (depth as number) >= 1 && (depth as number) <= MAX_HEADING_LEVEL;

	checkField(valid, 'heading', 'depth', depth, 'an integer from 1 to 6');

	return depth as number;
}

export function checkStart(start: unknown): number | null {
	// Like mdast and HTML, negative starts are allowed. Markdown can't write them, so it starts at 1.
	checkField(start === null || Number.isInteger(start), 'list', 'start', start, 'an integer or null');

	return start as number | null;
}

function required(node: MdastNode, field: string): string {
	const value = node[field];

	checkField(typeof value === 'string', node.type, field, value, 'a string');

	return value;
}

function optional(node: MdastNode, field: string): string | null {
	const value = node[field];

	return typeof value === 'string' ? value : null;
}

function makeList(tree: Tree, node: MdastNode): number {
	const ordered = node.ordered === true;
	const items = Array.isArray(node.children) ? node.children : [];
	const loose =
		node.spread === true || items.some((item) => item && typeof item === 'object' && itemLoose(item as MdastNode));
	const flags = (ordered ? ORDERED : 0) | (node.spread === true ? SPREAD : 0) | (loose ? LOOSE : 0);

	if (!ordered) {
		return tree.makeNode(LIST, flags);
	}

	// A missing start renders as 1 and reads back as null like remark's trees.
	const start = checkStart(node.start ?? null);
	const n = tree.makeNode(LIST, flags);

	tree.setNumber(n, start ?? NO_START);

	return n;
}

// Like remark-rehype, rows render as many cells as `align` has entries, or all their cells without `align`.
function makeTable(tree: Tree, node: MdastNode): number {
	if (!Array.isArray(node.align)) {
		return tree.makeNode(TABLE, NO_ALIGN);
	}

	const letters = Array.from(node.align, (align) => ALIGN_CODES.get(align) ?? 'n').join('');

	return tree.make(TABLE, 0, letters, null, null, -1, -1);
}

// References and definitions match by `identifier`, held in the label slot, and keep `label` as given.
function makeReference(tree: Tree, node: MdastNode, kind: number): number {
	let flags = 0;
	let value = '';
	let extra: string | null = null;

	if (kind === LINK_REF || kind === IMAGE_REF) {
		flags = referenceType(node) | (kind === IMAGE_REF ? NO_ALT : 0);
	} else if (kind === DEFINITION) {
		value = required(node, 'url');
		extra = optional(node, 'title');
	}

	const label = optional(node, 'identifier') ?? optional(node, 'label');

	if (label === null) {
		throw new TypeError(`picomark: ${article(node.type)} node needs an \`identifier\` or \`label\``);
	}

	const n = tree.make(kind, flags, value, extra, label, -1, -1);

	(tree.insertedLabels ??= new Map()).set(n, optional(node, 'label'));

	return n;
}

function referenceType(node: MdastNode): number {
	const type = REFERENCE_TYPES.indexOf((node.referenceType ?? 'full') as (typeof REFERENCE_TYPES)[number]);

	if (type === -1) {
		throw new TypeError(
			'picomark: `referenceType` must be "shortcut", "collapsed" or "full", got ' + describe(node.referenceType),
		);
	}

	return type;
}

function setData(tree: Tree, n: number, data: MdastNode['data']): void {
	if (data?.hChildren != null) {
		throw new TypeError(
			"picomark: `data.hChildren` isn't supported; insert mdast children or an `html` node instead",
		);
	}

	if (typeof data?.hName === 'string') {
		if (!HTML_NAME.test(data.hName)) {
			throw new TypeError('picomark: `data.hName` must be an HTML tag name, got ' + describe(data.hName));
		}

		(tree.hNames ??= new Map()).set(n, data.hName);
	}

	const hProperties = data?.hProperties;

	if (hProperties && typeof hProperties === 'object') {
		for (const [name, value] of Object.entries(hProperties)) {
			setAttribute(tree, n, name, value);
		}
	}
}

export function checkedFlag(checked: unknown): number {
	if (checked === true) {
		return CHECKED;
	}

	return checked === false ? UNCHECKED : 0;
}

// toMdast and toHast keep a hast property name as given, such as `tabIndex`, which can't be derived from the lowercase
// HTML name.
export function setAttribute(tree: Tree, n: number, name: string, value: unknown): void {
	const html = attributeName(name);
	const property = /^[a-z]+[A-Z]/.test(name) && propertyName(html) !== name ? name : undefined;

	tree.setAttribute(n, html, attributeValue(name, value), property);
}

// HTML attribute names are case-insensitive, so they are stored in lowercase.
function attributeName(name: string): string {
	if (typeof name !== 'string' || !HTML_NAME.test(name)) {
		throw new TypeError('picomark: attribute names must be valid HTML attribute names, got ' + describe(name));
	}

	const html = ATTRIBUTE_NAMES.get(name) ?? derivedAttributeName(name);

	// `__proto__` can't be an own property of the plain objects in mdast and hast, so it is rejected in any spelling.
	if (html === '__proto__') {
		throw new TypeError('picomark: attribute names must be valid HTML attribute names, got ' + describe(name));
	}

	return html;
}

function derivedAttributeName(name: string): string {
	if (/^data[A-Z]/.test(name)) {
		return name.replace(/[A-Z]/g, (upper) => '-' + upper.toLowerCase());
	}

	if (/^aria[A-Z]/.test(name)) {
		return 'aria-' + name.slice(4).toLowerCase();
	}

	return name.replace(/^(xlink|xmlns|xml)(?=[A-Z])/, '$1:').toLowerCase();
}

// `null`, `undefined` and `false` remove an attribute, including one picomark renders itself, like hast properties do.
function attributeValue(name: string, value: unknown): AttributeValue {
	if (value === null || value === undefined) {
		return false;
	}

	if (Array.isArray(value)) {
		// Throws for items that can't be strings, such as symbols, which `String(item)` would accept.
		value.join();

		return [...value];
	}

	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		return value;
	}

	throw new TypeError(
		`picomark: attribute ${describe(name)} must be a string, number, boolean, array or null, got ${describe(value)}`,
	);
}

export function setAlt(tree: Tree, n: number, alt: string): void {
	for (let child = tree.first(n); child; child = tree.next(child)) {
		tree.unlink(child);
	}

	tree.setFlags(n, tree.flags(n) & ~NO_ALT);

	if (alt) {
		tree.append(n, tree.make(TEXT, 0, alt, null, null, -1, -1));
	}
}

// Like nodes that remark plugins move, copies keep their positions.
function copy(document: Document, source: number): number {
	const tree = document.tree;
	const root = clone(document, source);
	// The last copied node and its copy, whose parents lead to where the next one goes.
	let from = source;
	let to = root;

	for (let n = tree.first(source); n; n = tree.following(n, source, true)) {
		while (from !== tree.parent(n)) {
			from = tree.parent(from);
			to = tree.parent(to);
		}

		const c = clone(document, n);

		tree.append(to, c);
		from = n;
		to = c;
	}

	return root;
}

function clone(document: Document, n: number): number {
	const tree = document.tree;
	const kind = tree.kind(n);

	if (definitionKind(kind)) {
		document.stale = true;
	}

	const c = tree.make(
		kind,
		tree.flags(n) & ~CLEAN,
		tree.value(n),
		tree.extra(n),
		tree.label(n),
		tree.start(n),
		tree.end(n),
	);

	tree.setNumber(c, tree.number(n));

	const hName = tree.hNames?.get(n);

	if (hName !== undefined) {
		tree.hNames!.set(c, hName);
	}

	const attributes = tree.attributes?.get(n);

	if (attributes) {
		const names = tree.propertyNames?.get(n);

		for (const [name, value] of attributes) {
			tree.setAttribute(c, name, value, names?.get(name));
		}
	}

	if (tree.insertedLabels?.has(n)) {
		tree.insertedLabels.set(c, tree.insertedLabels.get(n) ?? null);
	}

	return c;
}
