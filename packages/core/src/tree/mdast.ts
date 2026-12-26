import { propertyName } from '../common/attributes.ts';
import { unescapeMarkdown } from '../syntax/character-reference.ts';
import { footnoteKey } from '../syntax/footnote.ts';
import { labelOf, normalizeLabel } from '../syntax/link.ts';
import { htmlText } from '../syntax/raw-html.ts';
import { spaces } from '../syntax/shared.ts';
import { TASK_CLASS } from '../syntax/task-list.ts';
import {
	TYPES,
	LIST,
	ITEM,
	HEADING,
	CODE,
	INLINE_MATH,
	BREAK,
	MATH,
	DIRECTIVE,
	LABEL,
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
	SPREAD,
	UNCHECKED,
	CHECKED,
	NO_ALIGN,
	NO_ALT,
	REFERENCE_TYPES,
	REFERENCE_TYPE,
	TRUSTED,
	containerKind,
	definitionKind,
	hasChildren,
	positionOf,
} from './arena.ts';
import type { SyntaxKind } from '../common/syntax.ts';
import type { KindOf, NodeType, Tree, Position } from './arena.ts';
import type { Document } from './build.ts';
import type { PlainType } from './plugin.ts';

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

// V8 copies slices shorter than this instead of keeping a reference to the parent string.
const SLICED_STRING_MIN_LENGTH = 13;

// A copy of a string field that leaves the parser for mdast or a node view. Block text and many fields are slices of
// the source, so without it a field kept from the tree would keep the whole input alive.
export function own(value: string): string {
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
// `comments` keeps those in raw HTML. `breaks` replaces hard breaks and, unless it's empty, line endings in code spans.
export function textContent(tree: Tree, n: number, comments = true, breaks = ''): string {
	let text = '';

	for (let node = n; node; node = tree.following(node, n, true)) {
		const kind = tree.kind(node);

		if (kind === BREAK) {
			text += breaks;
		} else if (kind === INLINE_CODE && breaks) {
			text += spaces(tree.value(node));
		} else if (
			kind === TEXT ||
			kind === INLINE_CODE ||
			kind === HTML ||
			kind === CODE ||
			kind === INLINE_MATH ||
			kind === MATH ||
			kind === YAML ||
			kind === TOML
		) {
			text += kind === HTML && !comments ? htmlText(tree.value(node)) : tree.value(node);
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
		case INLINE_MATH:
		case HTML:
		case YAML:
		case TOML:
			node.value = own(tree.value(n));
			break;
		case DIRECTIVE:
			Object.assign(node, tree.syntax![DIRECTIVE]!.fields(own(tree.value(n))));
			break;
		case HEADING:
			node.depth = flags;
			break;
		case LIST:
			node.ordered = (flags & ORDERED) !== 0;
			node.start = tree.starts.get(n) ?? null;
			node.spread = (flags & SPREAD) !== 0;
			break;
		case ITEM:
			node.spread = (flags & SPREAD) !== 0;
			node.checked = flags & (CHECKED | UNCHECKED) ? (flags & CHECKED) !== 0 : null;
			break;
		case CODE:
			node.lang = ownOrNull(tree.extra(n));
		// falls through
		case MATH:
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
		default:
			kind satisfies KindOf<PlainType>;
	}
}

// A node's `data`: `hName` as plugins set it, and its attributes as `hProperties` (hast property names, `className` as an
// array, `false` where removed).
export function nodeData(tree: Tree, n: number): MdastNode['data'] {
	const hName = tree.hNames?.get(n);
	const attributes = tree.attributes?.get(n);
	const label = tree.flags(n) === LABEL;

	if (hName === undefined && !attributes && !label) {
		return undefined;
	}

	const data: MdastNode['data'] = hName === undefined ? {} : { hName };

	if (label) {
		data.directiveLabel = true;
	}

	if (!attributes) {
		return data;
	}

	const hProperties: Record<string, unknown> = {};

	for (const [name, { value, property = propertyName(name) }] of attributes) {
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

// Like remark-rehype, a list gets its class if one of its items renders as `<li>` with the class of a task item, which
// plugins can set, replace or remove. Other nodes that plugins put in a list don't count, as some of them render as nothing
// or without their element.
export function taskList(tree: Tree, list: number): boolean {
	for (let item = tree.first(list); item; item = tree.next(item)) {
		const { hName = 'li', hProperties } = nodeData(tree, item) ?? {};
		const classes = hProperties?.className ?? (tree.flags(item) & (UNCHECKED | CHECKED) ? [TASK_CLASS] : []);

		if (tree.kind(item) === ITEM && hName === 'li' && Array.isArray(classes) && classes.includes(TASK_CLASS)) {
			return true;
		}
	}

	return false;
}

// What building `data` reads: a unit per attribute, and per 2 characters of arrays, which it copies, and of classes, which
// it splits. Other strings, such as a long `src`, cost nothing.
export function dataUnits(tree: Tree, n: number): number {
	let units = 0;

	for (const [name, { value }] of tree.attributes?.get(n) ?? []) {
		units += 1 + (Array.isArray(value) || name === 'class' ? String(value).length >> 1 : 0);
	}

	return units;
}

// The `data` of a node in mdast: from its syntax plugin, with what other plugins set.
export function mdastData(tree: Tree, n: number): MdastNode['data'] {
	const set = nodeData(tree, n);
	const syntax = tree.syntax?.[tree.kind(n) as SyntaxKind]?.data(own(tree.value(n)));

	return syntax && set
		? { ...syntax, ...set, hProperties: { ...syntax.hProperties, ...set.hProperties } }
		: (syntax ?? set);
}

export function toMdast({ tree, root }: Document, position: boolean): MdastRoot {
	const result = toMdastNode(tree, root, position) as MdastRoot;

	tree.release();

	return result;
}

// The types that plugins see. Unlike in mdast, `raw` is one, and its kind comes after all others.
export const VIEW_TYPES: readonly NodeType[] = /* @__PURE__ */ (TYPES as readonly NodeType[]).concat('raw');

export function viewKind(tree: Tree, n: number): number {
	const kind = tree.kind(n);

	return kind === HTML && tree.flags(n) & TRUSTED ? TYPES.length : kind;
}

export function toMdastNode(tree: Tree, root: number, position: boolean, view = false): MdastNode {
	const convert = (n: number): MdastNode => {
		const kind = tree.kind(n);
		// V8 gives `{}` room for four fields, and other literals only for the ones they have.
		const node = {} as MdastNode;

		node.type = view ? VIEW_TYPES[viewKind(tree, n)] : TYPES[kind];

		const at = position ? positionOf(tree, n) : undefined;

		fields(tree, n, node);

		if (hasChildren(kind)) {
			node.children = [];
		}

		if (at) {
			node.position = at;
		}

		const data = mdastData(tree, n);

		if (data) {
			// Cloning also copies strings that are slices of the source, which would keep all of it in memory.
			node.data = structuredClone(data);
		}

		return node;
	};

	const result = convert(root);

	if (!result.children) {
		return result;
	}

	const ids = [root];
	const parents = [result];
	const children: MdastNode[] = [];

	while (ids.length !== 0) {
		const n = ids.pop()!;
		const parent = parents.pop()!;
		let count = 0;

		for (let c = tree.first(n); c; c = tree.next(c)) {
			const node = convert(c);

			children[count++] = node;

			if (node.children) {
				ids.push(c);
				parents.push(node);
			}
		}

		// A copy of their exact size, as pushing leaves most arrays with 17 slots.
		parent.children = children.slice(0, count);
	}

	return result;
}

/**
 * Content that plugins insert with `ctx.replace`, `ctx.insertBefore`, `ctx.insertAfter`, `ctx.prepend` and `ctx.append`:
 * a plain mdast node (whose children may also be node views or strings), a node view, which is copied with its
 * positions, or a string, which becomes a `text` node. HTML in an `html` node shows as text without
 * `allowDangerousHtml`, and in a `raw` node, it's always written as it is. `data.hName` and `data.hProperties` render
 * as in remark-rehype, `data.hChildren` throws, and other `data` fields are dropped.
 */
export type Content =
	| string
	| { readonly [VIEW_ID]: number }
	| { type: string; children?: readonly Content[]; [field: string]: unknown };
export const VIEW_ID: unique symbol = Symbol('picomark node');

export function article(type: string): string {
	return (/^[aeiou]/.test(type) ? 'an ' : 'a ') + type;
}

// Like remark-rehype, an item without a boolean `spread` is loose when it has more than one child.
export function itemLoose(item: MdastNode): boolean {
	return typeof item.spread === 'boolean' ? item.spread : Array.isArray(item.children) && item.children.length > 1;
}

// Every reader of the maps calls this first, as edits can make them stale. Pending content would render with the parsed
// definitions, so it's built. Returns what it read, as `indexDefinitions` does.
export function refreshDefinitions(document: Document): number {
	if (!document.stale) {
		return 0;
	}

	document.lazy?.build(document.root);

	return indexDefinitions(document);
}

// Returns what it read: a unit per node and per 8 characters of a label, which take that long to normalize.
export function indexDefinitions(document: Document): number {
	const { tree, root } = document;
	let units = 0;

	document.definitions.clear();
	document.footnotes.clear();
	document.stale = false;

	for (let n = tree.first(root); n;) {
		const kind = tree.kind(n);

		units++;

		if (definitionKind(kind)) {
			units += tree.label(n)!.length >> 3;

			const map = kind === DEFINITION ? document.definitions : document.footnotes;
			const key = kind === DEFINITION ? normalizeLabel(tree.label(n)!) : footnoteKey(tree.label(n)!);

			if (!map.has(key)) {
				map.set(key, n);
			}
		}

		// Only containers of blocks can hold definitions.
		n = tree.following(n, root, containerKind(kind));
	}

	return units;
}
