import { unescapeMarkdown } from '../syntax/character-reference.ts';
import { footnoteKey } from '../syntax/footnote.ts';
import { labelOf, normalizeLabel } from '../syntax/link.ts';
import {
	TYPES,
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
	ORDERED,
	NO_START,
	SPREAD,
	UNCHECKED,
	CHECKED,
	NO_ALIGN,
	NO_ALT,
	REFERENCE_TYPES,
	REFERENCE_TYPE,
	containerKind,
	definitionKind,
	hasChildren,
} from './arena.ts';
import type { Tree, Position } from './arena.ts';
import type { Document } from './build.ts';

/** A plain mdast node, as remark-parse with remark-gfm produces it. */
export type MdastNode = {
	type: string;
	children?: MdastNode[];
	position?: Position;
	data?: { hName?: string; hProperties?: Record<string, unknown>; hChildren?: unknown[]; [key: string]: unknown };
	[field: string]: unknown;
};

/** The root of an mdast tree. */
export type MdastRoot = MdastNode & { type: 'root'; children: MdastNode[] };

export const ALIGN: Record<string, 'left' | 'center' | 'right' | null> = {
	l: 'left',
	c: 'center',
	r: 'right',
	n: null,
};

const MAX_DESCRIBED_LENGTH = 100;

// V8 copies slices shorter than this instead of keeping a reference to the parent string.
const SLICED_STRING_MIN_LENGTH = 13;

// A copy of a string field that leaves the parser for mdast or a node view. Block text and many fields are slices of
// the source, so without it a field kept from the tree would keep the whole input alive.
function own(value: string): string {
	return value.length < SLICED_STRING_MIN_LENGTH ? value : (' ' + value).slice(1);
}

function ownOrNull(value: string | null): string | null {
	return value === null ? null : own(value);
}

// The `identifier` of a reference or definition: from the source label, or as given for inserted nodes.
function identifierOf(tree: Tree, n: number): string {
	return tree.insertedLabels?.has(n) ? tree.label(n)! : normalizeLabel(tree.label(n)!).toLowerCase();
}

function setLabel(tree: Tree, n: number, node: MdastNode): void {
	const label = labelOf(tree, n);

	if (label !== undefined) {
		node.label = own(label);
	}
}

/** The label that remark-stringify writes for a reference or definition: `label`, or else the decoded `identifier`. */
export function association(tree: Tree, n: number): string {
	return labelOf(tree, n) || unescapeMarkdown(tree.label(n)!);
}

// The text content of `n` like mdast-util-to-string: literal values (frontmatter too) and image alts, without breaks.
export function textContent(tree: Tree, n: number): string {
	let text = '';

	for (let node = n; node; node = tree.following(node, n, true)) {
		const kind = tree.kind(node);

		if (kind === TEXT || kind === INLINE_CODE || kind === HTML || kind === CODE || kind === YAML || kind === TOML) {
			text += tree.value(node);
		}
	}

	return text;
}

export function fields(tree: Tree, n: number, node: MdastNode): void {
	const flags = tree.flags(n);
	const kind = tree.kind(n);

	switch (kind) {
		case TEXT:
		case INLINE_CODE:
		case HTML:
		case YAML:
		case TOML:
			node.value = own(tree.value(n));
			break;
		case HEADING:
			node.depth = flags;
			break;
		case LIST: {
			const ordered = (flags & ORDERED) !== 0;

			node.ordered = ordered;
			node.start = ordered && tree.number(n) !== NO_START ? tree.number(n) : null;
			node.spread = (flags & SPREAD) !== 0;
			break;
		}
		case ITEM:
			node.spread = (flags & SPREAD) !== 0;
			node.checked = flags & (CHECKED | UNCHECKED) ? (flags & CHECKED) !== 0 : null;
			break;
		case CODE:
			node.lang = ownOrNull(tree.extra(n));
			node.meta = ownOrNull(tree.label(n));
			node.value = own(tree.value(n));
			break;
		case TABLE: {
			if (flags & NO_ALIGN) {
				break;
			}

			node.align = Array.from(tree.value(n), (letter) => ALIGN[letter]);
			break;
		}
		case LINK:
		case IMAGE:
			node.title = ownOrNull(tree.extra(n));
			node.url = own(tree.value(n));

			if (kind === IMAGE && !(flags & NO_ALT)) {
				node.alt = own(textContent(tree, n));
			}

			break;
		case DEFINITION:
			node.identifier = own(identifierOf(tree, n));
			setLabel(tree, n, node);
			node.title = ownOrNull(tree.extra(n));
			node.url = own(tree.value(n));
			break;
		case LINK_REF:
		case IMAGE_REF:
			if (kind === IMAGE_REF && !(flags & NO_ALT)) {
				node.alt = own(textContent(tree, n));
			}

			setLabel(tree, n, node);
			node.identifier = own(identifierOf(tree, n));
			node.referenceType = REFERENCE_TYPES[flags & REFERENCE_TYPE];
			break;
		case FOOTNOTE:
		case FOOTNOTE_REF:
			node.identifier = own(identifierOf(tree, n));
			setLabel(tree, n, node);
			break;
	}
}

// A node's `data`: `hName` as inserted, and its attributes as `hProperties` (hast property names, `className` as an
// array, `false` where removed).
export function nodeData(tree: Tree, n: number): MdastNode['data'] {
	const hName = tree.hNames?.get(n);
	const attributes = tree.attributes?.get(n);

	if (hName === undefined && !attributes) {
		return undefined;
	}

	const data: MdastNode['data'] = hName === undefined ? {} : { hName };

	if (!attributes) {
		return data;
	}

	const hProperties: Record<string, unknown> = {};
	const names = tree.propertyNames?.get(n);

	for (const [name, value] of attributes) {
		const property = names?.get(name) ?? propertyName(name);

		if (Array.isArray(value)) {
			hProperties[property] = [...value];
		} else if (property === 'className' && typeof value === 'string') {
			hProperties[property] = value.split(/[ \t\n\f\r]+/).filter(Boolean);
		} else {
			hProperties[property] = value;
		}
	}

	data.hProperties = hProperties;

	return data;
}

export function toMdastNode(tree: Tree, root: number, position: boolean): MdastNode {
	const convert = (n: number): MdastNode => {
		const kind = tree.kind(n);
		const node: MdastNode = { type: TYPES[kind] };
		const at = position ? tree.position(n) : undefined;

		fields(tree, n, node);

		if (hasChildren(kind)) {
			node.children = [];
		}

		if (at) {
			node.position = at;
		}

		const data = nodeData(tree, n);

		if (data) {
			node.data = data;
		}

		return node;
	};

	const result = convert(root);

	if (!result.children) {
		return result;
	}

	const ids = [root];
	const parents = [result];

	while (ids.length !== 0) {
		const n = ids.pop()!;
		const parent = parents.pop()!;
		const children: MdastNode[] = [];

		for (let c = tree.first(n); c; c = tree.next(c)) {
			const node = convert(c);

			children.push(node);

			if (node.children) {
				ids.push(c);
				parents.push(node);
			}
		}

		// A copy of their exact size, as pushing leaves most arrays with 17 slots.
		parent.children = children.slice();
	}

	return result;
}

/**
 * Content that plugins insert with `ctx.replace`, `ctx.insertBefore` and `ctx.insertAfter`: a plain mdast node (whose
 * children may also be node views or strings), a node view, which is copied with its positions, or a string, which
 * becomes a `text` node. `data.hName` and `data.hProperties` render as in remark-rehype, `data.hChildren` throws, and
 * other `data` fields are dropped.
 */
export type Content =
	| string
	| { readonly [VIEW_ID]: number }
	| { type: string; children?: readonly Content[]; [field: string]: unknown };
export const VIEW_ID: unique symbol = Symbol('picomark node');

/** A short description of a value for error messages, never the whole of an object. */
export function describe(value: unknown): string {
	if (typeof value === 'string') {
		return value.length > MAX_DESCRIBED_LENGTH
			? JSON.stringify(value.slice(0, MAX_DESCRIBED_LENGTH)) + '…'
			: JSON.stringify(value);
	}

	if (typeof value === 'function') {
		return 'a function';
	}

	if (value === null || typeof value !== 'object') {
		return String(value);
	}

	return Array.isArray(value) ? 'an array' : 'an object';
}

export function article(type: string): string {
	return (/^[aeiou]/.test(type) ? 'an ' : 'a ') + type;
}

// Like remark-rehype, an item without a boolean `spread` is loose when it has more than one child.
export function itemLoose(item: MdastNode): boolean {
	return typeof item.spread === 'boolean' ? item.spread : Array.isArray(item.children) && item.children.length > 1;
}

// hast property names whose HTML attribute name doesn't follow from the `data*` and `aria*` rules, like property-information.
export const ATTRIBUTE_NAMES: Map<string, string> = new Map([
	['className', 'class'],
	['htmlFor', 'for'],
	['httpEquiv', 'http-equiv'],
	['acceptCharset', 'accept-charset'],
]);

const PROPERTY_NAMES = new Map([...ATTRIBUTE_NAMES].map(([property, attribute]) => [attribute, property]));

// The hast property name of an HTML attribute name. Like remark-rehype with `hProperties`, other names are kept as given.
export function propertyName(name: string): string {
	return PROPERTY_NAMES.get(name) ?? name;
}

export function indexDefinitions(document: Document): void {
	const { tree, root } = document;

	document.definitions.clear();
	document.footnotes.clear();
	document.stale = false;

	for (let n = tree.first(root); n;) {
		const kind = tree.kind(n);

		if (definitionKind(kind)) {
			const map = kind === DEFINITION ? document.definitions : document.footnotes;
			const key = kind === DEFINITION ? normalizeLabel(tree.label(n)!) : footnoteKey(tree.label(n)!);

			if (!map.has(key)) {
				map.set(key, n);
			}
		}

		// Only containers of blocks can hold definitions.
		n = tree.following(n, root, containerKind(kind));
	}
}
