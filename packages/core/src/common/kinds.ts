import type { SyntaxHooks } from './syntax.ts';

export const TYPES = [
	'root',
	'blockquote',
	'list',
	'listItem',
	'paragraph',
	'heading',
	'thematicBreak',
	'code',
	'html',
	'table',
	'tableRow',
	'tableCell',
	'footnoteDefinition',
	'definition',
	'text',
	'emphasis',
	'strong',
	'delete',
	'inlineCode',
	'link',
	'image',
	'linkReference',
	'imageReference',
	'footnoteReference',
	'break',
	'inlineMath',
	'yaml',
	'toml',
	'math',
	'containerDirective',
] as const;
export type NodeType = (typeof TYPES)[number];
// Numeric kinds, the index of each type in `TYPES`. `TEXT` to `INLINE_MATH` stay contiguous for `phrasingKind`.
export const ROOT = 0;
export const QUOTE = 1;
export const LIST = 2;
export const ITEM = 3;
export const PARAGRAPH = 4;
export const HEADING = 5;
export const RULE = 6;
export const CODE = 7;
export const HTML = 8;
export const TABLE = 9;
export const ROW = 10;
export const CELL = 11;
export const FOOTNOTE = 12;
export const DEFINITION = 13;
export const TEXT = 14;
export const EMPHASIS = 15;
export const STRONG = 16;
export const DELETE = 17;
export const INLINE_CODE = 18;
export const LINK = 19;
export const IMAGE = 20;
export const LINK_REF = 21;
export const IMAGE_REF = 22;
export const FOOTNOTE_REF = 23;
export const BREAK = 24;
// INLINE_MATH, MATH and DIRECTIVE come only from the `syntax` option, which holds what they render as.
export const INLINE_MATH = 25;
export const YAML = 26;
export const TOML = 27;
export const MATH = 28;
export const DIRECTIVE = 29;
// Only in the block parser: fenced code and math, which trees store as CODE and MATH.
export const FENCE = 30;

// mdast-util-phrasing, without `html`.
export function phrasingKind(kind: number): boolean {
	return kind >= TEXT && kind <= INLINE_MATH;
}

// Kind predicates as bits, so hot walks test a kind with one lookup instead of a chain of comparisons.
const PARENT_BIT = 1;
const CONTAINER_BIT = 2;
const ATTENTION_BIT = 4;
// An image's description is its `alt`, not children.
const LEAVES = [
	TEXT,
	INLINE_CODE,
	HTML,
	CODE,
	RULE,
	BREAK,
	IMAGE,
	IMAGE_REF,
	DEFINITION,
	FOOTNOTE_REF,
	INLINE_MATH,
	YAML,
	TOML,
	MATH,
];
const KIND_BITS = Uint8Array.from(
	{ length: FENCE + 1 },
	(_, kind) =>
		(LEAVES.includes(kind) ? 0 : PARENT_BIT) |
		([QUOTE, LIST, ITEM, FOOTNOTE, DIRECTIVE].includes(kind) ? CONTAINER_BIT : 0) |
		([EMPHASIS, STRONG, DELETE].includes(kind) ? ATTENTION_BIT : 0),
);

export function hasChildren(kind: number): boolean {
	return (KIND_BITS[kind] & PARENT_BIT) !== 0;
}

export function containerKind(kind: number): boolean {
	return (KIND_BITS[kind] & CONTAINER_BIT) !== 0;
}

// Kinds that only the `syntax` option makes.
export function syntaxKind(kind: number): kind is keyof SyntaxHooks {
	return kind === INLINE_MATH || kind === MATH || kind === DIRECTIVE;
}

export function definitionKind(kind: number): boolean {
	return kind === DEFINITION || kind === FOOTNOTE;
}

export function attentionKind(kind: number): boolean {
	return (KIND_BITS[kind] & ATTENTION_BIT) !== 0;
}

// Text: needs no HTML escaping. A bit apart from the per-kind flags below.
export const CLEAN = 512;
// Paragraphs, also in the block parser: the label of a directive.
export const LABEL = 64;
// Lists and items: `spread` in mdast; LOOSE is CommonMark looseness, which decides paragraph wrapping.
export const ORDERED = 1;
export const SPREAD = 2;
export const LOOSE = 4;
export const UNCHECKED = 8;
export const CHECKED = 16;
// Ordered lists: the start of one without a start. Not an integer, unlike any start from mdast or HTML.
export const NO_START: number = -Infinity;
// Code and block HTML: the block ended with a line ending.
export const NEWLINE = 1;
// Tables inserted without `align`: rows render all their cells.
export const NO_ALIGN = 1;
// Images and image references inserted without `alt`.
export const NO_ALT = 4;
// Reference types, as stored in the low bits of the flags of references.
export const REFERENCE_TYPES = ['shortcut', 'collapsed', 'full'] as const;
export const REFERENCE_TYPE = 3;
export const REFERENCE_SHORTCUT = 0;
export const REFERENCE_COLLAPSED = 1;
export const REFERENCE_FULL = 2;
