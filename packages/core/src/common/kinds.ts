import type { SyntaxKind } from './syntax.ts';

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
/** The type of a node that plugins see: an mdast type, or `raw` for HTML that a plugin inserted as a `raw` node. */
export type NodeType = (typeof TYPES)[number] | 'raw';
// A numeric kind, the index of a type in `TYPES`.
export type Kind = Extract<keyof typeof TYPES, `${number}`> extends `${infer Index extends number}` ? Index : never;
export type KindOf<T extends (typeof TYPES)[number]> = { [K in Kind]: (typeof TYPES)[K] extends T ? K : never }[Kind];
// The kinds that the block parser uses.
export type BlockKind =
	| KindOf<
			| 'root'
			| 'blockquote'
			| 'list'
			| 'listItem'
			| 'paragraph'
			| 'heading'
			| 'thematicBreak'
			| 'code'
			| 'html'
			| 'table'
			| 'footnoteDefinition'
			| 'definition'
			| 'containerDirective'
	  >
	| typeof FENCE;

// The predicates below rely on the order of the kinds.
export const ROOT: KindOf<'root'> = 0;
export const QUOTE: KindOf<'blockquote'> = 1;
export const LIST: KindOf<'list'> = 2;
export const ITEM: KindOf<'listItem'> = 3;
export const PARAGRAPH: KindOf<'paragraph'> = 4;
export const HEADING: KindOf<'heading'> = 5;
export const RULE: KindOf<'thematicBreak'> = 6;
export const CODE: KindOf<'code'> = 7;
export const HTML: KindOf<'html'> = 8;
export const TABLE: KindOf<'table'> = 9;
export const ROW: KindOf<'tableRow'> = 10;
export const CELL: KindOf<'tableCell'> = 11;
export const FOOTNOTE: KindOf<'footnoteDefinition'> = 12;
export const DEFINITION: KindOf<'definition'> = 13;
export const TEXT: KindOf<'text'> = 14;
export const EMPHASIS: KindOf<'emphasis'> = 15;
export const STRONG: KindOf<'strong'> = 16;
export const DELETE: KindOf<'delete'> = 17;
export const INLINE_CODE: KindOf<'inlineCode'> = 18;
export const LINK: KindOf<'link'> = 19;
export const IMAGE: KindOf<'image'> = 20;
export const LINK_REF: KindOf<'linkReference'> = 21;
export const IMAGE_REF: KindOf<'imageReference'> = 22;
export const FOOTNOTE_REF: KindOf<'footnoteReference'> = 23;
export const BREAK: KindOf<'break'> = 24;
// INLINE_MATH, MATH and DIRECTIVE come only from the `syntax` option, which holds what they render as.
export const INLINE_MATH: KindOf<'inlineMath'> = 25;
export const YAML: KindOf<'yaml'> = 26;
export const TOML: KindOf<'toml'> = 27;
export const MATH: KindOf<'math'> = 28;
export const DIRECTIVE: KindOf<'containerDirective'> = 29;
// Only in the block parser: fenced code and math, which trees store as CODE and MATH.
export const FENCE: typeof TYPES.length = 30;

// Nodes whose text is their `value`.
export const LITERALS: readonly number[] = [TEXT, INLINE_CODE, HTML, CODE, INLINE_MATH, MATH, YAML, TOML];

// mdast-util-phrasing, without `html`.
export function phrasingKind(kind: number): boolean {
	return kind >= TEXT && kind <= INLINE_MATH;
}

// An image's description is its `alt`, not children.
export function hasChildren(kind: number): boolean {
	return (
		kind <= HEADING ||
		(kind >= TABLE && kind <= FOOTNOTE) ||
		attentionKind(kind) ||
		kind === LINK ||
		kind === LINK_REF ||
		kind === DIRECTIVE
	);
}

export function containerKind(kind: number): boolean {
	return (kind >= QUOTE && kind <= ITEM) || kind === FOOTNOTE || kind === DIRECTIVE;
}

// Whether HTML and code in a node of this kind are blocks.
export function holdsBlocks(kind: number): boolean {
	return kind === ROOT || containerKind(kind);
}

// Kinds that only the `syntax` option makes.
export function syntaxKind(kind: number): kind is SyntaxKind {
	return kind === INLINE_MATH || kind === MATH || kind === DIRECTIVE;
}

export function definitionKind(kind: number): boolean {
	return kind === DEFINITION || kind === FOOTNOTE;
}

export function attentionKind(kind: number): boolean {
	return kind >= EMPHASIS && kind <= DELETE;
}

// Text: needs no HTML escaping. A bit apart from the per-kind flags below.
export const CLEAN = 512;
// Paragraphs, also in the block parser: the label of a directive.
export const LABEL = 64;
// Lists and items: `spread` in mdast. LOOSE, only on lists, is CommonMark looseness, which decides paragraph wrapping:
// the parser sets it, and in trees, the HTML renderer.
export const ORDERED = 1;
export const SPREAD = 2;
export const LOOSE = 4;
export const UNCHECKED = 8;
export const CHECKED = 16;
// Code and block HTML: the block ended with a line ending.
export const NEWLINE = 1;
// HTML that a plugin inserted as a `raw` node.
export const TRUSTED = 2;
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

// The flags of code that isn't from the Markdown parser: only empty code has no line ending.
export function codeFlags(value: string): number {
	return value ? NEWLINE : 0;
}
