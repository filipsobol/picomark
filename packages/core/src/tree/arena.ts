import { ELEMENT_COST } from '../common/budget.ts';
import { CLEAN, ITEM, SPREAD } from '../common/kinds.ts';
import { lineEnd, nextLineStart } from '../syntax/shared.ts';
import type { AttributeValue } from '../common/attributes.ts';
import type { Budget } from '../common/budget.ts';
import type { Kind } from '../common/kinds.ts';
import type { SyntaxHooks } from '../common/syntax.ts';
import type { Block } from '../parse/block-data.ts';

export * from '../common/kinds.ts';

// What the strings and flags of a node hold, by kind. Kinds that aren't here have neither.
//
// | Kind                          | value                    | extra    | label | flags                                  |
// | ----------------------------- | ------------------------ | -------- | ----- | -------------------------------------- |
// | TEXT                          | text                     |          |       | CLEAN                                  |
// | INLINE_CODE, INLINE_MATH      | content                  |          |       |                                        |
// | YAML, TOML                    | without the fences       |          |       |                                        |
// | CODE                          | without the last newline | language | meta  | NEWLINE                                |
// | MATH                          | without the last newline |          | meta  | NEWLINE                                |
// | HTML                          | HTML                     |          |       | NEWLINE only in blocks, TRUSTED        |
// | LINK                          | URL                      | title    |       |                                        |
// | IMAGE                         | URL                      | title    |       | NO_ALT                                 |
// | DEFINITION                    | URL                      | title    | label |                                        |
// | LINK_REF                      |                          |          | label | a REFERENCE_TYPE                       |
// | IMAGE_REF                     |                          |          | label | a REFERENCE_TYPE, NO_ALT               |
// | FOOTNOTE, FOOTNOTE_REF        |                          |          | label |                                        |
// | HEADING                       |                          |          |       | the depth, not bits                    |
// | PARAGRAPH                     |                          |          |       | LABEL                                  |
// | LIST                          | (see `starts`)           |          |       | ORDERED, SPREAD, LOOSE                 |
// | ITEM                          |                          |          |       | SPREAD, UNCHECKED or CHECKED           |
// | TABLE                         | a letter per column      |          |       | NO_ALIGN                               |
// | DIRECTIVE                     | name and attributes      |          |       |                                        |
//
// Labels are as in the source, or the `identifier` of inserted nodes, whose `label` is in `insertedLabels`. The letters
// are the keys of `ALIGN`. A directive's value is as in Markdown. An image's description is in its children.
const KIND = 0;
const FLAGS = 1;
const PARENT = 2;
const FIRST = 3;
const LAST = 4;
const NEXT = 5;
const PREV = 6;
const START = 7;
const END = 8;
// Paragraphs, headings and tables of `markdownToHtml`: the block whose content isn't built yet, or 0.
const PENDING = 9;
const PASS = 10;
const STRIDE = 11;
const INITIAL_NODES = 256;
// The most nodes whose storage `release` keeps for the next tree, so one huge document isn't retained.
const SPARE_NODES = 16384;

const REMOVED = -1;
const NO_DATA = new Int32Array(0);

// Node storage of the last released tree, reused by the next one. A plugin calling picomark while another runs finds it
// taken, so its tree allocates its own, like the tree after a call that threw. `make` sets every field and nothing writes
// to the null node, so old contents don't matter.
let spare: Int32Array<ArrayBuffer> | undefined;

type Point = { line: number; column: number; offset: number };
/** Where a node is in the source, as in unist: `line` and `column` count from 1, `offset` from 0. */
export type Position = { start: Point; end: Point };

// An attribute that a plugin set. `value: false` removes it from the rendered element, including one that picomark renders
// itself. `property` is the hast property name the plugin gave, if any.
export type Attribute = { readonly value: AttributeValue; readonly property: string | undefined };

/**
 * A linked tree in one typed array: child, sibling and parent indices, source offsets and numeric kinds. No object per
 * node, so building and walking a tree leaves little for the garbage collector.
 * Strings live in parallel arrays: `values` (text, URLs, code), `extras` (titles, languages) and `labels` (labels, code meta).
 * Node 0 is the null node.
 */
export class Tree {
	readonly budget: Budget;
	readonly source: string;
	readonly syntax: SyntaxHooks | undefined;
	data: Int32Array<ArrayBuffer>;
	values: string[] = [''];
	extras: (string | null)[] = [null];
	labels: (string | null)[] = [null];
	attributes: Map<number, Map<string, Attribute>> | undefined;
	// Inserted references and definitions: their `label` as given, as `labels` holds their identifier.
	insertedLabels: Map<number, string | null> | undefined;
	hNames: Map<number, string> | undefined;
	// The starts of ordered lists that have one.
	readonly starts: Map<number, number> = new Map();
	size = 1;
	// The current visitor pass; nodes remember the pass that created them.
	pass = 0;
	// The offset where each line starts, scanned on first use.
	lines: number[] | undefined;
	// The line of the last point that `positionOf` found.
	line = 0;

	constructor(budget: Budget, source: string, syntax?: SyntaxHooks) {
		this.budget = budget;
		this.source = source;
		this.data = spare ?? new Int32Array(INITIAL_NODES * STRIDE);
		this.syntax = syntax;
		spare = undefined;
	}

	// Once the tree is written or converted. It's empty afterwards, so that late edits can't reach the next document.
	release(): void {
		// Empty if it was released before.
		if (this.data.length !== 0 && this.data.length <= SPARE_NODES * STRIDE) {
			spare = this.data;
		}

		this.data = NO_DATA;
	}

	// oxlint-disable-next-line max-params -- one parameter per slot: an options object would allocate on every node.
	make(
		kind: Kind,
		flags: number,
		value: string,
		extra: string | null = null,
		label: string | null = null,
		start = -1,
		end = -1,
	): number {
		// Plugins are the caller's own code: their nodes count by what they add to the tree once they're done.
		if (this.pass === 0) {
			this.budget.spend(
				ELEMENT_COST + value.length + (extra === null ? 0 : extra.length) + (label === null ? 0 : label.length),
			);
		}

		const n = this.size++;
		const at = n * STRIDE;

		if (at === this.data.length) {
			const grown = new Int32Array(at * 2);

			grown.set(this.data);
			this.data = grown;
		}

		const data = this.data;

		data[at + KIND] = kind;
		data[at + FLAGS] = flags;
		data[at + PARENT] = data[at + FIRST] = data[at + LAST] = data[at + NEXT] = data[at + PREV] = 0;
		data[at + START] = start;
		data[at + END] = end;
		data[at + PENDING] = 0;
		data[at + PASS] = this.pass;
		this.values[n] = value;
		this.extras[n] = extra;
		this.labels[n] = label;

		return n;
	}

	makeNode(kind: Kind, flags = 0, start = -1, end = -1): number {
		return this.make(kind, flags, '', null, null, start, end);
	}

	kind(n: number): Kind {
		return this.data[n * STRIDE + KIND] as Kind;
	}
	flags(n: number): number {
		return this.data[n * STRIDE + FLAGS];
	}
	parent(n: number): number {
		return this.data[n * STRIDE + PARENT];
	}
	first(n: number): number {
		return this.data[n * STRIDE + FIRST];
	}
	last(n: number): number {
		return this.data[n * STRIDE + LAST];
	}
	next(n: number): number {
		return this.data[n * STRIDE + NEXT];
	}
	prev(n: number): number {
		return this.data[n * STRIDE + PREV];
	}
	start(n: number): number {
		return this.data[n * STRIDE + START];
	}
	end(n: number): number {
		return this.data[n * STRIDE + END];
	}
	pending(n: number): Block | 0 {
		return this.data[n * STRIDE + PENDING] as Block | 0;
	}
	born(n: number): number {
		return this.data[n * STRIDE + PASS];
	}
	removed(n: number): boolean {
		return this.data[n * STRIDE + PASS] === REMOVED;
	}
	extra(n: number): string | null {
		return this.extras[n];
	}
	label(n: number): string | null {
		return this.labels[n];
	}

	value(n: number): string {
		return this.values[n];
	}

	setFlags(n: number, flags: number): void {
		this.data[n * STRIDE + FLAGS] = flags;
	}
	setPending(n: number, pending: Block | 0): void {
		this.data[n * STRIDE + PENDING] = pending;
	}
	setStart(n: number, start: number): void {
		this.data[n * STRIDE + START] = start;
	}
	setEnd(n: number, end: number): void {
		this.data[n * STRIDE + END] = end;
	}

	setValue(n: number, value: string): void {
		this.values[n] = value;
		this.data[n * STRIDE + FLAGS] &= ~CLEAN;
	}

	append(parent: number, child: number): void {
		this.link(parent, this.data[parent * STRIDE + LAST], 0, child);
	}

	// 0 for either end.
	link(parent: number, prev: number, next: number, child: number): void {
		this.data[child * STRIDE + PARENT] = parent;
		this.join(parent, prev, child);
		this.join(parent, child, next);
	}

	join(parent: number, prev: number, next: number): void {
		const data = this.data;

		if (prev) {
			data[prev * STRIDE + NEXT] = next;
		} else {
			data[parent * STRIDE + FIRST] = next;
		}

		if (next) {
			data[next * STRIDE + PREV] = prev;
		} else {
			data[parent * STRIDE + LAST] = prev;
		}
	}

	// Unlinks `n` and marks its subtree removed. Its own links stay, so a walk positioned on it can continue to its old sibling.
	unlink(n: number): void {
		const data = this.data;
		const at = n * STRIDE;

		this.join(data[at + PARENT], data[at + PREV], data[at + NEXT]);

		for (let node = n; node;) {
			data[node * STRIDE + PASS] = REMOVED;
			node = this.following(node, n, true);
		}
	}

	// Next node in preorder within the subtree of `root`, or 0. `enter: false` skips the children of `n`.
	following(n: number, root: number, enter: boolean): number {
		const data = this.data;

		if (enter) {
			const first = data[n * STRIDE + FIRST];

			if (first) {
				return first;
			}
		}

		for (let node = n; node && node !== root; node = data[node * STRIDE + PARENT]) {
			const next = data[node * STRIDE + NEXT];

			if (next) {
				return next;
			}
		}

		return 0;
	}
}

// Functions rather than methods, as bundlers can leave them out where nothing uses them.

export function moveChildren(tree: Tree, from: number, to: number): void {
	const data = tree.data;

	for (let child = data[from * STRIDE + FIRST]; child;) {
		const next = data[child * STRIDE + NEXT];

		tree.link(to, data[to * STRIDE + LAST], 0, child);
		child = next;
	}

	data[from * STRIDE + FIRST] = data[from * STRIDE + LAST] = 0;
}

// Puts `node` in the place of the siblings from `first` to `last`, which become its children.
export function wrap(tree: Tree, first: number, last: number, node: number): void {
	const data = tree.data;
	const parent = data[first * STRIDE + PARENT];

	tree.link(parent, data[first * STRIDE + PREV], data[last * STRIDE + NEXT], node);
	data[node * STRIDE + FIRST] = first;
	data[node * STRIDE + LAST] = last;
	data[first * STRIDE + PREV] = 0;
	data[last * STRIDE + NEXT] = 0;

	for (let child = first; child; child = data[child * STRIDE + NEXT]) {
		data[child * STRIDE + PARENT] = node;
	}
}

// Replaces `n` with its children and marks it removed.
export function unwrap(tree: Tree, n: number): void {
	const data = tree.data;
	const at = n * STRIDE;
	const parent = data[at + PARENT];
	let prev = data[at + PREV];
	const next = data[at + NEXT];

	for (let child = data[at + FIRST]; child;) {
		const following = data[child * STRIDE + NEXT];

		tree.link(parent, prev, next, child);
		prev = child;
		child = following;
	}

	tree.join(parent, prev, next);

	data[at + FIRST] = data[at + LAST] = 0;
	data[at + PASS] = REMOVED;
}

function point(tree: Tree, offset: number): Point {
	const lines = (tree.lines ??= lineStarts(tree.source));
	let low = 0;
	let high = lines.length;
	// Points are mostly read in document order, so search from the last line found, which often holds this offset too.
	const last = tree.line;

	if (lines[last] <= offset) {
		low = last;

		if (lines[last + 1] > offset) {
			high = last + 1;
		}
	}

	while (high - low > 1) {
		const middle = (low + high) >>> 1;

		if (lines[middle] <= offset) {
			low = middle;
		} else {
			high = middle;
		}
	}

	tree.line = low;

	return { line: low + 1, column: offset - lines[low] + 1, offset };
}

export function positionOf(tree: Tree, n: number): Position | undefined {
	const start = tree.start(n);

	return start < 0 ? undefined : { start: point(tree, start), end: point(tree, tree.end(n)) };
}

// Like in remark-rehype, a list is loose when it or one of its items is spread.
export function looseList(tree: Tree, list: number): boolean {
	let loose = (tree.flags(list) & SPREAD) !== 0;

	for (let item = tree.first(list); item && !loose; item = tree.next(item)) {
		loose = tree.kind(item) === ITEM && (tree.flags(item) & SPREAD) !== 0;
	}

	return loose;
}

function lineStarts(source: string): number[] {
	const lines = [0];
	const cr = source.includes('\r');
	let start = 0;

	for (let i = lineEnd(source, 0, cr); i !== -1; i = lineEnd(source, start, cr)) {
		start = nextLineStart(source, i);
		lines.push(start);
	}

	return lines;
}
