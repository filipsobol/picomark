// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.

import { CHECKED, ITEM, LIST, ORDERED, PARAGRAPH, SPREAD, UNCHECKED } from '../tree/arena.ts';
import { append, childList, specificContent, wrap } from './wrap.ts';
import type { Tree } from '../tree/arena.ts';
import type { Converter } from './converter.ts';

export function list(state: Converter, n: number): void {
	const tree = state.tree;
	const ordered = state.hast.tag(n) === 'ol';
	const items = specificContent(tree, state.children(n), ITEM);
	const node = state.parent(LIST, n, items, (ordered ? ORDERED : 0) | spreadFlag(tree, items));

	if (ordered) {
		const start = Number.parseInt(state.hast.attribute(n, 'start') ?? '', 10);

		tree.starts.set(node, Number.isFinite(start) ? start : 1);
	}
}

// Leaves out a leading checkbox, also at the start of leading paragraphs and labels, from the item's content.
export function listItem(state: Converter, n: number): void {
	const hast = state.hast;
	let head = hast.first(n);

	while (hast.is(head, 'p') || hast.is(head, 'label')) {
		head = hast.first(head);
	}

	// Also a `hidden` one, as pages hide it to draw their own.
	const type = hast.attribute(head, 'type');
	const checkbox = hast.is(head, 'input') && (type === 'checkbox' || type === 'radio') ? head : 0;

	// It comes before any item inside this one, which can then replace it.
	state.checkbox = checkbox;

	const children = wrap(state.tree, state.children(n));
	let flags = childList(hast, n).some((child) => hast.is(child, 'p')) ? SPREAD : itemFlag(state.tree, children);

	if (checkbox) {
		flags |= hast.attribute(checkbox, 'checked') !== undefined ? CHECKED : UNCHECKED;

		// The writer puts the checkbox in the paragraph that the item starts with.
		if (state.tree.kind(children[0]) !== PARAGRAPH) {
			children.unshift(state.tree.makeNode(PARAGRAPH));
		}
	}

	state.parent(ITEM, n, children, flags);
}

// Unlike in hast-util-to-mdast, only a `p` directly in an item or more than one paragraph spreads it, not a nested list.
function itemFlag(tree: Tree, children: number[]): number {
	return children.filter((child) => tree.kind(child) === PARAGRAPH).length > 1 ? SPREAD : 0;
}

// Groups the children of a `dl` (and of `div`s in it) into titles and definitions, and converts them in that order.
export function dl(state: Converter, n: number): void {
	const hast = state.hast;
	const tree = state.tree;
	const content = childList(hast, n).flatMap((child) => (hast.is(child, 'div') ? childList(hast, child) : child));
	const groups: [titles: number[], definitions: number[]][] = [];
	let previous = 0;

	for (const child of content) {
		const title = hast.is(child, 'dt');

		if (!previous || (title && hast.is(previous, 'dd'))) {
			groups.push([[], []]);
		}

		groups[groups.length - 1][title ? 0 : 1].push(child);
		previous = child;
	}

	const items: number[] = [];

	for (const group of groups) {
		const result = group.flatMap((nodes) => definitionContent(tree, state.nodes(nodes)));

		if (!result.length) {
			continue;
		}

		const item = tree.makeNode(ITEM, itemFlag(tree, result));

		append(tree, item, result);
		items.push(item);
	}

	if (items.length) {
		state.parent(LIST, n, items, spreadFlag(tree, items));
	}
}

function definitionContent(tree: Tree, nodes: number[]): number[] {
	const items = specificContent(tree, nodes, ITEM);

	if (items.length === 0) {
		return items;
	}

	if (items.length === 1) {
		return childList(tree, items[0]);
	}

	const node = tree.makeNode(LIST, spreadFlag(tree, items));

	append(tree, node, items);

	return [node];
}

// Unlike in hast-util-to-mdast, the items of a spread list with more than one child are spread too: `markdownToHtml`
// gives them paragraphs, which would spread them on the next round trip.
function spreadFlag(tree: Tree, items: number[]): number {
	if (items.length < 2 || !items.some((item) => tree.flags(item) & SPREAD)) {
		return 0;
	}

	for (const item of items) {
		if (tree.first(item) !== tree.last(item)) {
			tree.setFlags(item, tree.flags(item) | SPREAD);
		}
	}

	return SPREAD;
}
