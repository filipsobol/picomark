// Unlike remark-stringify, markdownToMarkdown first brings the tree into shapes that Markdown can hold, so text can't
// come back as markup: as HTML such as `<ul>text</ul>` or `<b><blockquote>` makes, a run of phrasing in a container of
// blocks becomes a paragraph, list items outside a list get one, and content outside list items in a list gets an item.
// Blocks inside phrasing give way to their content (see `flatten`), and so do links in links and spans in spans of
// their kind. Content outside rows and cells in a table gets them. Lists, emphasis, strong, delete and paragraphs that
// write nothing go, as the text around them would be escaped for their markers, and text, code or spans of one kind
// next to each other join (see `joinNeighbors`).

import { autolink } from '../syntax/autolink.ts';
import { isLineEnding, isSpace, spaces, whitespace } from '../syntax/shared.ts';
import {
	ROOT,
	LIST,
	ITEM,
	PARAGRAPH,
	HEADING,
	CODE,
	HTML,
	TABLE,
	ROW,
	CELL,
	BREAK,
	TEXT,
	EMPHASIS,
	STRONG,
	DELETE,
	INLINE_CODE,
	INLINE_MATH,
	MATH,
	DIRECTIVE,
	LABEL,
	IMAGE,
	IMAGE_REF,
	LINK,
	LINK_REF,
	UNCHECKED,
	CHECKED,
	containerKind,
	phrasingKind,
	attentionKind,
	moveChildren,
	unwrap,
	wrap,
} from '../tree/arena.ts';
import { inlineHtmlOnly, unclosedHtml } from './text.ts';
import type { Tree } from '../tree/arena.ts';

const PHRASING_CONTEXTS = new Set([PARAGRAPH, HEADING, CELL, EMPHASIS, STRONG, DELETE, LINK, LINK_REF]);

export function normalize(tree: Tree, root: number, gfm: boolean): void {
	const contexts = reshape(tree, root);

	dropEmpty(tree, contexts, gfm);

	// Parents first, as a span that joins the one before it can put two more next to each other.
	for (const n of contexts) {
		joinNeighbors(tree, n);
	}
}

// Gives each container children it can hold, and returns the nodes whose children are phrasing, parents first.
function reshape(tree: Tree, root: number): number[] {
	const contexts: number[] = [];
	const emptyLists: number[] = [];

	// Not in images: their description is written as text, and nested ones would take quadratic time.
	for (let n = root, kind; n; n = tree.following(n, root, kind !== IMAGE && kind !== IMAGE_REF)) {
		kind = tree.kind(n);

		if (kind === LIST) {
			trimHtml(tree, n);
			wrapRuns(tree, n, (child) => tree.kind(child) !== ITEM, ITEM);

			if (!tree.first(n)) {
				emptyLists.push(n);
			}
		} else if (kind === TABLE) {
			wrapRuns(tree, n, (child) => tree.kind(child) !== ROW, ROW);
		} else if (kind === ROW) {
			wrapRuns(tree, n, (child) => tree.kind(child) !== CELL, CELL);
		} else if (kind === ROOT || containerKind(kind)) {
			unwrapCells(tree, n);
			wrapRuns(
				tree,
				n,
				(child, run) =>
					phrasingKind(tree.kind(child)) ||
					(tree.kind(child) === HTML && inlineHtmlOnly(tree.value(child), run)),
				PARAGRAPH,
			);
			wrapRuns(tree, n, (child) => tree.kind(child) === ITEM, LIST);
			trimHtml(tree, n);
		} else if (PHRASING_CONTEXTS.has(kind)) {
			flatten(tree, n);
			contexts.push(n);
		}
	}

	// A list without items writes nothing, but would keep the item around it from looking empty (`-` under a
	// paragraph would then read as a setext underline) or put a blank line at its start.
	for (const list of emptyLists) {
		tree.unlink(list);
	}

	return contexts;
}

function dropEmpty(tree: Tree, contexts: number[], gfm: boolean): void {
	// Children before their parents, so a parent emptied by its children goes too.
	for (let i = contexts.length - 1; i >= 0; i--) {
		const n = contexts[i];
		const kind = tree.kind(n);

		moveEdges(tree, n, kind);

		if (tree.first(n)) {
			continue;
		}

		const parent = tree.parent(n);
		// A task item keeps its paragraph for the checkbox, which only GFM writes.
		const task = gfm && tree.flags(parent) & (CHECKED | UNCHECKED) && tree.kind(parent) === ITEM;
		// Empty brackets also make a label, which only the first child can be.
		const label = tree.flags(n) === LABEL && tree.kind(parent) === DIRECTIVE && tree.first(parent) === n;

		if (attentionKind(kind) || (kind === PARAGRAPH && !task && !label)) {
			tree.unlink(n);
		}
	}
}

// Unlike remark-stringify, hard breaks and white space at the start or end of a span go before or after it, as in
// `<i>a<br></i>b` and `<b>a </b>b`: next to the marker they would need character references, and an encoded line ending
// isn't a break. A break at the end of a paragraph or heading goes, as it would read as a backslash, and one at the end
// of a table cell shows nothing.
function moveEdges(tree: Tree, n: number, kind: number): void {
	let moved = attentionKind(kind);

	while (moved) {
		moved = moveEdge(tree, n, true) || moveEdge(tree, n, false);
	}

	while ((kind === PARAGRAPH || kind === HEADING || kind === CELL) && tree.kind(tree.last(n)) === BREAK) {
		tree.unlink(tree.last(n));
	}
}

function moveEdge(tree: Tree, n: number, atStart: boolean): boolean {
	const child = atStart ? tree.first(n) : tree.last(n);
	const kind = tree.kind(child);
	const value = kind === TEXT ? tree.value(child) : '';
	let at = atStart ? 0 : value.length;

	while (whitespace(value.charCodeAt(atStart ? at : at - 1))) {
		at += atStart ? 1 : -1;
	}

	const rest = atStart ? value.slice(at) : value.slice(0, at);

	if (kind !== BREAK && rest === value) {
		return false;
	}

	const moved = (atStart ? value.slice(0, at) : value.slice(at)).replaceAll(/[ \t\r\n]+/g, ' ');
	const parent = tree.parent(n);
	const outside = atStart ? tree.prev(n) : tree.next(n);

	if (rest) {
		tree.setValue(child, rest);
	} else {
		tree.unlink(child);
	}

	if (moved !== ' ' || spaceShows(tree, parent, outside, atStart)) {
		tree.link(parent, atStart ? outside : n, atStart ? n : outside, tree.make(kind, 0, moved, null, null, -1, -1));
	}

	return true;
}

// Whether a space shows in `parent` next to `outside`: not next to another one or a break, or at the edge of a block.
function spaceShows(tree: Tree, parent: number, outside: number, atEnd: boolean): boolean {
	const kind = tree.kind(outside);

	if (!outside) {
		return attentionKind(tree.kind(parent)) || tree.kind(parent) === LINK || tree.kind(parent) === LINK_REF;
	}

	return kind !== BREAK && !(kind === TEXT && /[ \t\r\n]/.test(tree.value(outside).at(atEnd ? -1 : 0)!));
}

// Blank lines that plugins put at the start of an HTML block would end a list item after its bullet, and a block
// that writes nothing would still get blank lines around it, which do the same or join the lists around it, or,
// directly in a list, make an empty item. One that only the end of its container ended, as `> <!--` can be, would take
// in the blocks after it once a plugin unwraps the container, so it goes too. Blank lines at the end of HTML go as
// well: at the end of a container, HTML that keeps them, such as an unclosed comment, also takes in the blank line
// written after the container, one more on each round trip. HTML after phrasing goes in its paragraph (see `reshape`)
// and stays.
function trimHtml(tree: Tree, parent: number): void {
	let run = false;

	for (let child = tree.first(parent); child;) {
		const next = tree.next(child);
		const kind = tree.kind(child);

		if (kind === HTML && !run) {
			const value = trimBlankLinesAtEnd(tree.value(child).replace(/^[ \t\r\n]*[\r\n]/, ''));

			if (/^[ \t\r\n]*$/.test(value) || (next && unclosedHtml(value))) {
				tree.unlink(child);
			} else {
				tree.setValue(child, value);
			}
		} else if (kind !== HTML) {
			run = phrasingKind(kind);
		}

		child = next;
	}
}

// A scan, as a regex anchored at the end backtracks over every run of white space that something else follows.
function trimBlankLinesAtEnd(value: string): string {
	let end = value.length;

	while (end > 0 && (isSpace(value.charCodeAt(end - 1)) || isLineEnding(value.charCodeAt(end - 1)))) {
		end--;
	}

	const lineEnding = value.slice(end).search(/[\r\n]/);

	return lineEnding === -1 ? value : value.slice(0, end + lineEnding);
}

// Rows and cells outside a table, as @picomark/browser/html makes for a lone `<td>`, give way to a paragraph for each cell:
// a cell's content written as flow would get no paragraph escapes.
function unwrapCells(tree: Tree, parent: number): void {
	for (let child = tree.first(parent); child;) {
		const kind = tree.kind(child);
		const first = tree.first(child);
		const next = (kind === ROW && first) || tree.next(child);

		if (kind === CELL && first) {
			wrap(tree, first, tree.last(child), tree.makeNode(PARAGRAPH));
		}

		if (kind === ROW || kind === CELL) {
			unwrap(tree, child);
		}

		child = next;
	}
}

// Wraps each run of children of `parent` that pass `test` (told whether a run has started) in a new node of `kind`.
function wrapRuns(tree: Tree, parent: number, test: (child: number, run: boolean) => boolean, kind: number): void {
	let first = 0;

	for (let child = tree.first(parent); ; child = tree.next(child)) {
		if (child && test(child, first !== 0)) {
			first ||= child;
			continue;
		}

		if (first) {
			wrap(tree, first, child ? tree.prev(child) : tree.last(parent), tree.makeNode(kind));
		}

		first = 0;

		if (!child) {
			return;
		}
	}
}

// Unlike remark-stringify, HTML in phrasing that reads back as an autolink is left out, as `<!--@b.co>` would, which
// turns the rest of the comment into live markup. In a table cell, `\|` reads back as `|`, so `<!--\|@b.co>` would too.
function readsAsAutolink(value: string): boolean {
	return value.startsWith('<') && autolink(spaces(value).replaceAll('\\|', '|'), 0) !== 0;
}

// Kept where phrasing goes: `handle` writes them as they are, or as inline code and math.
const BLOCK_LEAVES = [HTML, CODE, MATH];

// Blocks inside phrasing (from HTML such as `<b><blockquote>` or `<h2><ul>`) give way to their content, with spaces
// around it: written as blocks, their line endings would end the paragraph, heading or table row and turn escaped
// text into markup. Unlike remark-stringify, in a table cell breaks go around it instead, which a cell writes as
// `<br>`, so its lines stay apart. Code stays, as `handle` writes it as inline code there.
function flatten(tree: Tree, n: number): void {
	const separators: number[] = [];
	let cell = n;

	while (phrasingKind(tree.kind(cell))) {
		cell = tree.parent(cell);
	}

	const breaks = tree.kind(cell) === CELL;

	for (let child = tree.first(n); child;) {
		const next = tree.next(child);
		const kind = tree.kind(child);
		const value = kind === HTML || kind === TEXT || codeKind(kind) || mathKind(kind) ? tree.value(child) : null;

		// Empty text, HTML and code go too: they would hide what follows a `<` from its escaping, neighbors from
		// `joinNeighbors`, and that `n` writes nothing from `dropEmpty`. Empty code would also be a run of backticks, which
		// could open a span that never closes.
		if (value === '' || (kind === HTML && readsAsAutolink(value!))) {
			tree.unlink(child);
			child = next;
			continue;
		}

		const inside = nested(tree, n, kind);

		if (!inside && (phrasingKind(kind) || BLOCK_LEAVES.includes(kind))) {
			child = next;
			continue;
		}

		if (!inside) {
			addSeparators(tree, n, child, breaks, separators);
		}

		const resume = tree.first(child) || next;

		unwrap(tree, child);
		child = resume;
	}

	// Blocks that held nothing leave their separators at an edge or next to each other.
	for (const node of separators) {
		const prev = tree.prev(node);
		const next = tree.next(node);

		if (!prev || !next || separated(tree, prev, breaks, false) || separated(tree, next, breaks, true)) {
			tree.unlink(node);
		}
	}
}

function addSeparators(tree: Tree, parent: number, n: number, breaks: boolean, separators: number[]): void {
	const prev = tree.prev(n);
	const next = tree.next(n);

	if (prev && !separated(tree, prev, breaks, false)) {
		tree.link(parent, prev, n, separator(tree, breaks, separators));
	}

	if (next && !separated(tree, next, breaks, true)) {
		tree.link(parent, n, next, separator(tree, breaks, separators));
	}
}

function separator(tree: Tree, breaks: boolean, separators: number[]): number {
	const node = tree.make(breaks ? BREAK : TEXT, 0, breaks ? '' : ' ', null, null, -1, -1);

	separators.push(node);

	return node;
}

function separated(tree: Tree, n: number, breaks: boolean, atStart: boolean): boolean {
	if (breaks) {
		return tree.kind(n) === BREAK;
	}

	return tree.kind(n) === TEXT && /\s/.test(tree.value(n).at(atStart ? 0 : -1) ?? '');
}

// Whether a child of `kind` in phrasing `n` would be a link in a link, where the outer one would come back as text and
// its title as raw HTML, or a span in a span of its kind, which adds nothing. `flatten` is done with what's around `n`,
// so that's at most four spans and links.
function nested(tree: Tree, n: number, kind: number): boolean {
	const link = kind === LINK || kind === LINK_REF;

	if (!link && !attentionKind(kind)) {
		return false;
	}

	for (let outer = n; phrasingKind(tree.kind(outer)); outer = tree.parent(outer)) {
		const outerKind = tree.kind(outer);

		if (outerKind === kind || (link && (outerKind === LINK || outerKind === LINK_REF))) {
			return true;
		}
	}

	return false;
}

function codeKind(kind: number): boolean {
	return kind === CODE || kind === INLINE_CODE;
}

function mathKind(kind: number): boolean {
	return kind === MATH || kind === INLINE_MATH;
}

// Code spans next to each other would share their backtick runs, which could open a span that never closes and leave
// the code as Markdown, and the markers of spans of one kind would read as one run. They join, and so does text that
// plugins leave next to text, as `1` and `.` need an escape only together.
function joinNeighbors(tree: Tree, parent: number): void {
	for (let child = tree.first(parent); child;) {
		const next = tree.next(child);
		const kind = tree.kind(child);
		const nextKind = tree.kind(next);

		if (codeKind(kind) ? codeKind(nextKind) : kind === TEXT && nextKind === TEXT) {
			tree.setValue(child, tree.value(child) + tree.value(next));
			tree.unlink(next);
		} else if (attentionKind(kind) && nextKind === kind) {
			moveChildren(tree, next, child);
			tree.unlink(next);
		} else {
			// Math would share its markers too, but joined it could mean something else.
			if (mathKind(kind) && mathKind(nextKind)) {
				tree.link(parent, child, next, tree.make(HTML, 0, '<!---->', null, null, -1, -1));
			}

			child = next;
		}
	}
}
