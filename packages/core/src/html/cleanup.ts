// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.

import { trimEnd, skipSpace } from '../syntax/shared.ts';
import {
	CELL,
	CODE,
	HEADING,
	IMAGE,
	INLINE_CODE,
	LINK,
	PARAGRAPH,
	ROOT,
	TEXT,
	attentionKind,
	containerKind,
	hasChildren,
	moveChildren,
} from '../tree/arena.ts';
import { collapseWhitespace } from './text.ts';
import type { Tree } from '../tree/arena.ts';

// hast-util-to-mdast's `exit`. Collapsing white space in text is left to `collapseText`: it gives the same result on
// merged text, and would make long runs of merges quadratic here. Recursion is bounded by the nesting limit of `Hast`.
export function cleanup(tree: Tree, n: number, root: number = n): void {
	const kind = tree.kind(n);

	for (let child = hasChildren(kind) ? tree.first(n) : 0, next; child; child = next) {
		next = tree.next(child);
		cleanup(tree, child, root);
	}

	// Unlike hast-util-to-mdast, also cells, whose edges HTML doesn't show white space at either, as after a field that's
	// left out (`<td>a <input type=password>`).
	if (kind === HEADING || kind === PARAGRAPH || kind === ROOT || kind === CELL) {
		const head = tree.first(n);

		if (head && tree.kind(head) === TEXT) {
			setText(tree, head, tree.value(head).slice(skipSpace(tree.value(head), 0)));
		}

		const tail = tree.last(n);

		if (tail && tree.kind(tail) === TEXT) {
			const value = tree.value(tail);

			setText(tree, tail, value.slice(0, trimEnd(value, 0, value.length)));
		}
	}

	// What's left of a link split around blocks.
	if (kind === LINK && !tree.first(n)) {
		tree.unlink(n);
	}

	if (n === root || !mergeable(kind)) {
		return;
	}

	const prev = tree.prev(n);

	if (attentionKind(kind) ? !tree.first(n) : !tree.value(n)) {
		tree.unlink(n);
	} else if (prev && tree.kind(prev) === kind) {
		merge(tree, prev, n);
	}
}

// White space that `collapseWhitespace` changes.
const UNCOLLAPSED = /[\t\n\f\r]| {2}/;

// Unlike hast-util-to-mdast, which only removes spaces and tabs around line endings in text, collapses white space in
// text, inline code and code in phrasing (written as inline code) as HTML shows it, so the Markdown doesn't change on
// the next round trip. Runs come from tables and blocks read as text, and from merged text around fields left out.
export function collapseText(tree: Tree, root: number): void {
	for (let n = root; n; n = tree.following(n, root, tree.kind(n) !== IMAGE)) {
		const kind = tree.kind(n);

		// Most values have nothing to collapse.
		if (
			(kind === TEXT || kind === INLINE_CODE || (kind === CODE && !flowParent(tree, n))) &&
			UNCOLLAPSED.test(tree.value(n))
		) {
			tree.setValue(n, collapseWhitespace(tree.value(n), false));
		}
	}
}

// Whether `n` is in the root or a container, where code is written as a block.
function flowParent(tree: Tree, n: number): boolean {
	const kind = tree.kind(tree.parent(n));

	return kind === ROOT || containerKind(kind);
}

function setText(tree: Tree, n: number, value: string): void {
	if (value) {
		tree.setValue(n, value);
	} else {
		tree.unlink(n);
	}
}

// Merges `n` into its previous sibling of the same kind. hast-util-to-mdast then visits the merged node again,
// which can only change something where the two meet: where they are parents, their children there merge next.
function merge(tree: Tree, first: number, second: number): void {
	let prev = first;
	let n = second;

	for (;;) {
		const kind = tree.kind(n);
		let junction = 0;

		if (kind === TEXT || kind === INLINE_CODE) {
			tree.setValue(prev, tree.value(prev) + tree.value(n));
		} else {
			junction = tree.last(prev);
			moveChildren(tree, n, prev);
		}

		if (tree.start(prev) >= 0 && tree.start(n) >= 0) {
			tree.setEnd(prev, tree.end(n));
		}

		tree.unlink(n);

		const next = junction && tree.next(junction);

		if (!next || tree.kind(next) !== tree.kind(junction) || !mergeable(tree.kind(next))) {
			return;
		}

		prev = junction;
		n = next;
	}
}

function mergeable(kind: number): boolean {
	return kind === TEXT || kind === INLINE_CODE || attentionKind(kind);
}
