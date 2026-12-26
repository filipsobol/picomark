// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.

import { CELL, ROW, TABLE } from '../tree/arena.ts';
import { styleValue } from './hast.ts';
import { append, childList, specificContent } from './wrap.ts';
import type { Converter } from './converter.ts';
import type { Hast } from './hast.ts';

const ALIGN_LETTERS = /* @__PURE__ */ new Map([
	['left', 'l'],
	['center', 'c'],
	['right', 'r'],
]);
// The largest `colspan` browsers use.
const MAX_COLSPAN = 1000;

export function table(state: Converter, n: number, children: number[]): void {
	const tree = state.tree;
	const rows = specificContent(tree, children, ROW);

	if (isHeadless(state.hast, n)) {
		rows.unshift(tree.makeNode(ROW));
	}

	const grid = rows.map((tableRow) => specificContent(tree, childList(tree, tableRow), CELL));
	const align: (string | undefined)[] = [];
	const columns = placeCells(state, rows, grid, align);
	const letters = Array.from({ length: columns }, (_, column) => align[column] ?? 'n').join('');
	const node = state.make(TABLE, 0, letters, null, n);

	for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
		// A fresh row, as the old one still links to its children from before.
		const old = rows[rowIndex];
		const fresh = tree.makeNode(ROW, 0, tree.start(old), tree.end(old));
		const cells = grid[rowIndex];

		while (cells.length < columns) {
			cells.push(tree.makeNode(CELL));
		}

		append(tree, fresh, cells);
		tree.append(node, fresh);
	}

	state.out.push(node);
}

// Puts the cells of each row of `grid` in their columns, with empty cells in the gaps, sets the alignment of each
// column in `align`, and returns the number of columns. Like browsers (and unlike hast-util-to-mdast, which splices
// empty cells in at the index of a cell in its own row), each column is taken until the row where its row spans end,
// at the latest at the end of the row group (`rowspan=0` reaches it), and cells go in the next free column, which
// gets the first valid `align` of its cells.
function placeCells(state: Converter, rows: number[], grid: number[][], align: (string | undefined)[]): number {
	const { hast, tree } = state;
	const taken: number[] = [];
	let columns = 1;

	for (let rowIndex = 0; rowIndex < grid.length; rowIndex++) {
		const placed: number[] = [];
		const group = rowGroup(state, rows[rowIndex]);

		// A row of its own, outside the parsed row groups, is a group too.
		if (group === undefined || group !== rowGroup(state, rows[rowIndex - 1])) {
			taken.length = 0;
		}

		for (const node of grid[rowIndex]) {
			while (taken[placed.length] > rowIndex) {
				placed.push(tree.makeNode(CELL));
			}

			// The null node, without attributes, for a cell that no element made.
			const element = state.elements.get(node) ?? 0;
			const rowSpan = span(hast, element, 'rowspan');
			const colSpan = Math.min(span(hast, element, 'colspan') || 1, MAX_COLSPAN);
			const column = placed.length;
			const end = rowSpan === 0 ? Infinity : rowIndex + rowSpan;

			// Unlike in hast-util-to-mdast, also from `style`, which editors write, and which wins over `align` in browsers.
			align[column] ??= ALIGN_LETTERS.get(
				styleValue(hast, element, 'text-align') || hast.attribute(element, 'align') || '',
			);
			placed.push(node);

			while (placed.length < column + colSpan) {
				placed.push(tree.makeNode(CELL));
			}

			for (let other = column; other < column + colSpan; other++) {
				taken[other] = Math.max(taken[other] ?? 0, end);
			}
		}

		grid[rowIndex] = placed;
		columns = Math.max(columns, placed.length);
	}

	return columns;
}

function isHeadless(hast: Hast, element: number): boolean {
	let rowIndex = 0;

	for (let n = hast.first(element); n; n = hast.following(n, element, !hast.is(n, 'table'))) {
		if (hast.is(n, 'thead') || (hast.is(n, 'th') && rowIndex < 2)) {
			return false;
		}

		if (hast.is(n, 'tr')) {
			rowIndex++;
		}
	}

	return true;
}

// Like browsers, spans below 0 or that don't parse count as 1. A row span of 0 reaches the end of the row group.
function span(hast: Hast, element: number, name: string): number {
	const value = Number.parseInt(hast.attribute(element, name) ?? '', 10);

	return value >= 0 ? value : 1;
}

function rowGroup(state: Converter, row: number): number | undefined {
	const element = state.elements.get(row);

	return element && state.hast.parent(element);
}
