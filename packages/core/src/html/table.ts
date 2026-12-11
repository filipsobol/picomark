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
// The largest spans browsers use.
const MAX_COLSPAN = 1000;
const MAX_ROWSPAN = 65534;

export function cell(state: Converter, n: number, children: number[]): void {
	const node = state.make(CELL, 0, '', null, n);

	append(state.tree, node, children);

	// Like browsers, spans below 1 or that don't parse count as 1, except a row span of 0, which reaches the end of
	// the row group.
	const rowSpan = nonNegative(state.hast.attribute(n, 'rowspan'));
	const colSpan = nonNegative(state.hast.attribute(n, 'colspan'));

	(state.cells ??= new Map()).set(node, [
		rowSpan === 0 ? 0 : Math.min(rowSpan || 1, MAX_ROWSPAN),
		Math.min(colSpan || 1, MAX_COLSPAN),
		// Unlike in hast-util-to-mdast, also from `style`, which editors write, and which wins over `align` in browsers.
		styleValue(state.hast, n, 'text-align') || state.hast.attribute(n, 'align') || '',
	]);
	state.out.push(node);
}

export function row(state: Converter, n: number, children: number[]): void {
	state.parent(ROW, n, specificContent(state.tree, children, CELL));
	(state.groups ??= new Map()).set(state.out[state.out.length - 1], state.hast.parent(n));
}

export function table(state: Converter, n: number, children: number[], headless: boolean): void {
	const tree = state.tree;
	const rows = specificContent(tree, children, ROW);

	if (headless) {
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
	const tree = state.tree;
	const taken: number[] = [];
	let columns = 1;

	for (let rowIndex = 0; rowIndex < grid.length; rowIndex++) {
		const placed: number[] = [];
		const group = state.groups?.get(rows[rowIndex]);

		// A row of its own, outside the parsed row groups, is a group too.
		if (group === undefined || group !== state.groups?.get(rows[rowIndex - 1])) {
			taken.length = 0;
		}

		for (const node of grid[rowIndex]) {
			while (taken[placed.length] > rowIndex) {
				placed.push(tree.makeNode(CELL));
			}

			const [rowSpan, colSpan, value] = state.cells?.get(node) ?? [1, 1, ''];
			const column = placed.length;
			const end = rowSpan === 0 ? Infinity : rowIndex + rowSpan;

			align[column] ??= ALIGN_LETTERS.get(value);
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

export function isHeadless(hast: Hast, element: number): boolean {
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

// HTML's rules for parsing non-negative integers, or NaN: `" 2x"` is 2, `"1e2"` is 1, and `" "` and `"-1"` don't parse.
function nonNegative(value: string | undefined): number {
	const match = /^[\t\n\f\r ]*([+-]?)(\d+)/.exec(value ?? '');

	return !match || (match[1] === '-' && Number(match[2]) !== 0) ? Number.NaN : Number.parseInt(match[2], 10);
}
