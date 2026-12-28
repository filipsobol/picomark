// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.

import { BREAK, LINK, LIST, PARAGRAPH, TEXT, attentionKind, hasChildren, phrasingKind } from '../tree/arena.ts';
import { whitespace } from './text.ts';
import type { Kind, Tree } from '../tree/arena.ts';
import type { Hast } from './hast.ts';

// The null node. In lists of nodes for `wrap`, it ends the run of phrasing content.
export const EDGE = 0;

export function append(tree: Tree, parent: number, children: number[]): void {
	for (const child of children) {
		tree.append(parent, child);
	}
}

export function childList(tree: Tree | Hast, n: number): number[] {
	const children: number[] = [];

	for (let child = tree.first(n); child; child = tree.next(child)) {
		children.push(child);
	}

	return children;
}

export function pushAll(out: number[], nodes: number[]): void {
	for (const node of nodes) {
		out.push(node);
	}
}

export function dropSurroundingBreaks(tree: Tree, nodes: number[]): number[] {
	let start = 0;
	let end = nodes.length;

	while (start < end && tree.kind(nodes[start]) === BREAK) {
		start++;
	}

	while (end > start && tree.kind(nodes[end - 1]) === BREAK) {
		end--;
	}

	return start === 0 && end === nodes.length ? nodes : nodes.slice(start, end);
}

// hast-util-to-mdast's `toSpecificContent`: nodes of another kind go into the next node of `kind`, or the last.
// Unlike there, a list right after an item goes into that item, as it looks in browsers.
export function specificContent(tree: Tree, nodes: number[], kind: Kind): number[] {
	const results: number[] = [];
	let queue: number[] = [];

	for (const node of nodes) {
		if (tree.kind(node) === LIST && results.length && !queue.length) {
			tree.append(results[results.length - 1], node);
			continue;
		}

		if (tree.kind(node) !== kind) {
			queue.push(node);
			continue;
		}

		for (let i = queue.length - 1; i >= 0; i--) {
			tree.link(node, 0, tree.first(node), queue[i]);
		}

		queue = [];
		results.push(node);
	}

	if (queue.length) {
		let node = results[results.length - 1];

		if (!node) {
			node = tree.makeNode(kind);
			results.push(node);
		}

		append(tree, node, queue);
	}

	return results;
}

// Whether a node is flow content or contains some, other than empty elements, so that those don't split the text around
// them. `known` remembers the answers for nested calls, which `wrap` makes for each link or formatting inside another.
// Recursion is bounded by the nesting limit of `Hast`.
export function hasFlow(tree: Tree, n: number, known?: Map<number, boolean>): boolean {
	let found = known?.get(n);

	if (found === undefined) {
		// Nested media search the same nodes at every level.
		tree.budget.spend(1);

		const kind = tree.kind(n);

		found = !phrasingKind(kind) && (!hasChildren(kind) || tree.first(n) !== 0);

		for (let child = hasChildren(kind) ? tree.first(n) : 0; child && !found; child = tree.next(child)) {
			found = hasFlow(tree, child, known);
		}

		known?.set(n, found);
	}

	return found;
}

// Implied paragraphs (hast-util-to-mdast's `wrap`): groups runs of phrasing content in paragraphs, or in copies of a
// link or formatting `parent`, which also go around the phrasing content in each flow child. A link or formatting with
// flow inside is grouped first, with itself as `parent`, and its parts then join the run around it.
export function wrap(tree: Tree, nodes: number[], parent = 0, flow: Map<number, boolean> = new Map()): number[] {
	const result: number[] = [];
	const queue: number[] = [];

	for (const node of nodes) {
		const kind = tree.kind(node);

		if ((kind === LINK || attentionKind(kind)) && hasFlow(tree, node, flow)) {
			const parts = wrap(tree, childList(tree, node), node, flow);

			// The parts of a link or formatting go through every level around it.
			tree.budget.spend(parts.length);

			for (const part of parts) {
				addPart(tree, part, queue, result, parent);
			}
		} else {
			addPart(tree, node, queue, result, parent);
		}
	}

	if (queue.length) {
		phrasingRun(tree, queue, result, parent);
	}

	if (!parent) {
		return result;
	}

	return result.map((node) => {
		if (phrasingKind(tree.kind(node)) || !hasChildren(tree.kind(node))) {
			return node;
		}

		const copy = shallowCopy(tree, node);

		append(tree, copy, wrap(tree, childList(tree, node), parent, flow));

		return copy;
	});
}

function addPart(tree: Tree, node: number, queue: number[], result: number[], parent: number): void {
	if (phrasingKind(tree.kind(node))) {
		queue.push(node);

		return;
	}

	if (queue.length) {
		phrasingRun(tree, queue, result, parent);
		queue.length = 0;
	}

	if (node !== EDGE) {
		result.push(node);
	}
}

function phrasingRun(tree: Tree, queue: number[], result: number[], parent: number): void {
	if (parent) {
		// Line breaks next to a block don't show.
		if (queue.every((node) => tree.kind(node) === BREAK)) {
			return;
		}

		const copy = shallowCopy(tree, parent);

		append(tree, copy, queue);
		result.push(copy);

		return;
	}

	if (queue.every((node) => tree.kind(node) === TEXT && whitespace(tree.value(node)))) {
		return;
	}

	const paragraph = tree.makeNode(PARAGRAPH);

	append(tree, paragraph, dropSurroundingBreaks(tree, queue));
	result.push(paragraph);
}

function shallowCopy(tree: Tree, n: number): number {
	const copy = tree.make(tree.kind(n), tree.flags(n), tree.value(n), tree.extra(n), null, tree.start(n), tree.end(n));

	if (tree.starts.has(n)) {
		tree.starts.set(copy, tree.starts.get(n)!);
	}

	return copy;
}
