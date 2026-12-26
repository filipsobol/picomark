// How the Markdown writer separates blocks: a blank line, or in a tight list item, a line ending where that's enough. How a
// heading is written depends on that too, as a setext heading can need a blank line before it.

import { HTML_TAG } from '../syntax/raw-html.ts';
import { delimiterRow } from '../syntax/table.ts';
import {
	BREAK,
	CHECKED,
	DEFINITION,
	DIRECTIVE,
	HEADING,
	HTML,
	IMAGE,
	IMAGE_REF,
	ITEM,
	LIST,
	PARAGRAPH,
	QUOTE,
	RULE,
	SPREAD,
	TABLE,
	TEXT,
	UNCHECKED,
	attentionKind,
	containerKind,
} from '../tree/arena.ts';
import { textContent } from '../tree/mdast.ts';
import { taskParagraph } from './normalize.ts';
import { endsAtBlankLine, hasLineEnding, htmlKind, singleHtmlBlock } from './text.ts';
import type { Tree } from '../tree/arena.ts';
import type { Settings } from './options.ts';

// What `MarkdownWriter` passes in. The functions return Markdown as it writes it, for the few decisions that depend on it.
export type Spacing = {
	readonly tree: Tree;
	readonly gfm: boolean;
	readonly settings: Settings;
	// The cells of a table row.
	cells(row: number): string[];
	// The first character that phrasing `n`, which isn't a span, starts with.
	firstCharacter(n: number): string;
	// Raw HTML in a paragraph or setext heading, which may lose line endings.
	htmlLines(value: string): string;
};

const MAX_SETEXT_DEPTH = 2;

// How the first line of a block starts. These decide whether a block right before it, without a blank line in between,
// would take the line in: continue with it, or change because of it.
// A block such as a fence, which only some HTML takes in.
const STARTS_BLOCK = 1;
// A paragraph, setext heading or definition.
const STARTS_TEXT = 2;
// HTML that can't interrupt a paragraph.
const STARTS_TAG = 4;
// A list that can't interrupt a paragraph, or a container that starts with one (see `canInterrupt`).
const STARTS_LIST = 8;
const STARTS_TABLE = 16;
// A line that turns a paragraph before it into a heading or table: `---`, or a table header like a delimiter row.
const STARTS_UNDERLINE = 32;
// The starts that a block takes in, by what is open at its end.
const PARAGRAPH_TAKES = STARTS_TEXT | STARTS_TAG | STARTS_LIST | STARTS_UNDERLINE;
// A paragraph or definition at the end of a list or block quote would take in the header row of a table after that.
const NESTED_PARAGRAPH_TAKES = STARTS_TEXT | STARTS_TAG | STARTS_TABLE;
// Text can follow a definition on the next line. A table can't, as GitHub would read the definition as text.
const DEFINITION_TAKES = STARTS_TAG | STARTS_LIST | STARTS_TABLE;
// Text that starts with a tag is a row. A complete tag alone is one only in markdown-it and marked.
const TABLE_TAKES = STARTS_TEXT | STARTS_TAG | STARTS_TABLE;
const EVERYTHING = -1;

// The line endings between flow siblings `left` and `right`.
export function between(spacing: Spacing, left: number, right: number, parent: number): string {
	const { tree } = spacing;
	const leftKind = tree.kind(left);
	const rightKind = tree.kind(right);
	const parentKind = tree.kind(parent);
	const task = spacing.gfm && parentKind === ITEM && tree.flags(parent) & (CHECKED | UNCHECKED);

	// `tightDefinitions`: no blank line between definitions. In a task item that starts with definitions, they stay
	// tight up to its paragraph, which keeps its checkbox only then.
	if (
		leftKind === DEFINITION &&
		(rightKind === DEFINITION
			? spacing.settings.tightDefinitions || (task && tree.kind(tree.first(parent)) === DEFINITION)
			: rightKind === PARAGRAPH && task && taskParagraph(tree, right))
	) {
		return '\n';
	}

	if ((parentKind !== LIST && parentKind !== ITEM) || tree.flags(parent) & SPREAD) {
		return '\n\n';
	}

	return tightBetween(spacing, left, right);
}

// Whether tight list or list item `n` needs a blank line, which makes it read back as loose.
export function loosens(spacing: Spacing, n: number): boolean {
	const { tree } = spacing;

	for (let child = tree.first(n), next; child && (next = tree.next(child)); child = next) {
		if (between(spacing, child, next, n) === '\n\n') {
			return true;
		}
	}

	return false;
}

// Whether heading `n` is written as setext (underlined) instead of ATX (`#`): with the `setext` option, unless that makes
// a tight item loose, or if its content has line endings.
export function headingAsSetext(spacing: Spacing, n: number): boolean {
	const { tree } = spacing;

	if (tree.flags(n) > MAX_SETEXT_DEPTH || !textContent(tree, n)) {
		return false;
	}

	if (spacing.settings.setext && !setextLoosens(spacing, n)) {
		return true;
	}

	// A heading with a line ending in its content can only be setext. Image alt doesn't count.
	let child = tree.first(n);

	while (child) {
		const kind = tree.kind(child);

		if (kind === BREAK) {
			return true;
		}

		// Unlike remark, only line endings that are written count: code goes on one line, and HTML may too.
		if (
			(kind === TEXT && hasLineEnding(tree.value(child))) ||
			(kind === HTML && hasLineEnding(spacing.htmlLines(tree.value(child))))
		) {
			return true;
		}

		child = tree.following(child, n, kind !== IMAGE && kind !== IMAGE_REF);
	}

	return false;
}

// The line endings between blocks in a tight list or list item: one, unless `left` takes in how `right` starts.
function tightBetween(spacing: Spacing, left: number, right: number): string {
	const { tree } = spacing;
	const leftKind = tree.kind(left);
	const rightKind = tree.kind(right);

	// Two block quotes would become one.
	if (leftKind === QUOTE && rightKind === QUOTE) {
		return '\n\n';
	}

	const takes = takesIn(tree, left);

	if (!(takes & startOf(spacing, right))) {
		return readsAsTitle(spacing, left, right) ? '\n\\' : '\n';
	}

	// A line of only `>` at the end or start of a block quote separates it without the blank line that would make the
	// item loose, as in `- > a\n  >\n  b`. HTML would take in the one at the start.
	return leftKind === QUOTE || (rightKind === QUOTE && takes !== EVERYTHING) ? '\n>\n' : '\n\n';
}

// The starts of blocks that the end of block `n` would take in from the next line.
function takesIn(tree: Tree, n: number): number {
	const tail = lastBlock(tree, n);
	const nested = tail !== n;

	switch (tree.kind(tail)) {
		case PARAGRAPH:
			return nested ? NESTED_PARAGRAPH_TAKES : PARAGRAPH_TAKES;
		case DEFINITION:
			return nested ? NESTED_PARAGRAPH_TAKES : DEFINITION_TAKES;
		case TABLE:
			// One without rows reads back as a paragraph.
			if (!tree.first(tail)) {
				return nested ? NESTED_PARAGRAPH_TAKES : PARAGRAPH_TAKES;
			}

			// remark and marked move a table into the list or block quote before it if that ends in a table.
			return nested ? STARTS_TABLE : TABLE_TAKES;
		case HTML: {
			const value = tree.value(tail);

			// The end of a container ends an HTML block, but not HTML from plugins that is or ends in a paragraph
			// (`<span>x</span>`).
			return !singleHtmlBlock(value, tree.syntax) || (!nested && endsAtBlankLine(value)) ? EVERYTHING : 0;
		}
		default:
			return 0;
	}
}

function startOf(spacing: Spacing, n: number): number {
	const { tree } = spacing;

	switch (tree.kind(n)) {
		case PARAGRAPH:
		case DEFINITION:
			return STARTS_TEXT;
		case HEADING:
			return headingAsSetext(spacing, n) ? STARTS_TEXT : STARTS_BLOCK;
		case RULE:
			return spacing.settings.rule === '-' ? STARTS_UNDERLINE : STARTS_BLOCK;
		case TABLE:
			// One without rows reads back as a paragraph.
			return !tree.first(n) || delimiterHeader(spacing, n) ? STARTS_TABLE | STARTS_UNDERLINE : STARTS_TABLE;
		case HTML: {
			const kind = htmlKind(tree.value(n));

			return kind === 0 || kind === HTML_TAG ? STARTS_TAG : STARTS_BLOCK;
		}
		default:
			return canInterrupt(tree, n) ? STARTS_BLOCK : STARTS_LIST;
	}
}

// Whether the header row of `table` would read as a delimiter row. Padding it to one cell per `align` entry, or else
// to the widest row, adds empty cells, which a delimiter row can't have.
function delimiterHeader(spacing: Spacing, table: number): boolean {
	const { tree } = spacing;
	const cells = spacing.cells(tree.first(table));
	const header = '|' + cells.join('|') + '|';
	let widest = 0;

	for (let row = tree.first(table); row; row = tree.next(row)) {
		let size = 0;

		for (let cell = tree.first(row); cell; cell = tree.next(cell)) {
			size++;
		}

		widest = Math.max(widest, size);
	}

	return cells.length >= (tree.value(table).length || widest) && delimiterRow(header, 0, header.length) !== '';
}

// Whether paragraph or setext heading `right` starts with what would read as the title that definition `left` lacks.
function readsAsTitle(spacing: Spacing, left: number, right: number): boolean {
	const { tree } = spacing;
	const rightKind = tree.kind(right);
	const first = tree.first(right);

	return (
		tree.kind(left) === DEFINITION &&
		!tree.extra(left) &&
		(rightKind === PARAGRAPH || (rightKind === HEADING && headingAsSetext(spacing, right))) &&
		!attentionKind(tree.kind(first)) &&
		/^["'(]/.test(spacing.firstCharacter(first))
	);
}

// Whether heading `n` in a tight item would need a blank line before it as setext, which makes the item loose, and
// not as ATX, which some HTML takes in too. A block quote ends its last block with `>`.
function setextLoosens(spacing: Spacing, n: number): boolean {
	const { tree } = spacing;
	const parent = tree.parent(n);
	const prev = tree.prev(n);

	if (!prev || tree.kind(parent) !== ITEM || tree.flags(parent) & SPREAD || tree.kind(prev) === QUOTE) {
		return false;
	}

	return (takesIn(tree, prev) & (STARTS_TEXT | STARTS_BLOCK)) === STARTS_TEXT;
}

// Whether the lists that block `n` starts with can interrupt a paragraph: only ones with a first item that isn't empty
// can, and if they're ordered, only from 1. remark and Sätteri apply that to lists in other blocks too, as in `> 7. a`,
// and read them as text, where escaped text and code would turn into HTML. A block quote then starts with a line of only
// `>`, and other blocks after a blank line, which makes a tight item loose.
function canInterrupt(tree: Tree, n: number): boolean {
	for (let node = n; openEnded(tree.kind(node)); node = tree.first(node)) {
		const start = tree.starts.get(node) ?? 1;
		const first = tree.first(node);

		if (tree.kind(node) === LIST && ((start > -1 && start !== 1) || (first && !tree.first(first)))) {
			return false;
		}
	}

	return true;
}

// Whether blocks of `kind` start and end with the blocks in them, unlike ones between fences.
function openEnded(kind: number): boolean {
	return containerKind(kind) && kind !== DIRECTIVE;
}

// The last block at the end of `n`, which a line after it could continue.
function lastBlock(tree: Tree, n: number): number {
	let tail = n;

	while (openEnded(tree.kind(tail)) && tree.last(tail)) {
		tail = tree.last(tail);
	}

	return tail;
}
