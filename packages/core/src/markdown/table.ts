// Derived from markdown-table and mdast-util-gfm-table (MIT, © Titus Wormer); see LICENSE.
// Lays out GFM tables like remark-gfm, which uses markdown-table with `fillRows: false`.
import { describe } from '../common/describe.ts';
import type { Budget } from '../common/budget.ts';
import type { Settings } from './options.ts';

// How the cells of a table are laid out: `align` has one letter per column (`l`, `c`, `r` or `n`), `longest` the width
// of each column, and `aligned` whether cells are padded to it.
type Layout = { align: string; longest: number[]; padding: boolean; aligned: boolean };

export function markdownTable(cells: string[][], align: string, settings: Settings, budget: Budget): string {
	const layout: Layout = {
		align,
		longest: [],
		padding: settings.tableCellPadding !== false,
		aligned: settings.tablePipeAlign,
	};
	const widest = cells.reduce((most, row) => Math.max(most, row.length), 0);
	const head = cells[0];

	// The header row has a cell for each `align` entry, or else for each column of the widest row.
	while (head && head.length < (align.length || widest)) {
		head.push('');
	}

	const columns = Math.max(widest, head?.length ?? 0);
	const sizes = cells.map((row) => (layout.aligned ? widths(row, settings.stringLength, layout.longest) : []));
	const delimiters = delimiterCells(layout, columns);

	// Only the delimiters under the header row are written.
	delimiters.length = cells[0]?.length ?? 0;

	// A table without rows is its delimiter row of no columns.
	const rows = cells.length ? [cells[0], delimiters, ...cells.slice(1)] : [delimiters];
	const rowSizes = cells.length ? [sizes[0], layout.longest, ...sizes.slice(1)] : [layout.longest];

	// Padding every cell to its column's widest cell lets one wide cell over many short rows multiply the input, so a
	// table whose padding the budget can't pay for is written unaligned, as with `tablePipeAlign: false`.
	if (layout.aligned && budget.align(alignCost(layout, rows, rowSizes))) {
		for (let column = 0; column < delimiters.length; column++) {
			const delimiter = delimiters[column];

			delimiters[column] = delimiter.replace('-', '-'.repeat(layout.longest[column] - delimiter.length + 1));
		}
	} else {
		layout.aligned = false;
	}

	return rows.map((row, r) => tableLine(layout, row, rowSizes[r])).join('\n');
}

// The widths of the cells of `row`, which also widen the columns in `longest`.
function widths(row: string[], stringLength: (value: string) => number, longest: number[]): number[] {
	const sizes: number[] = [];

	for (let column = 0; column < row.length; column++) {
		const size = stringLength(row[column]);

		if (!(Number.isFinite(size) && size >= 0)) {
			throw new Error(
				`picomark: \`stringLength\` must return a finite, non-negative number, got ${describe(size)}`,
			);
		}

		sizes[column] = size;

		if (longest[column] === undefined || size > longest[column]) {
			longest[column] = size;
		}
	}

	return sizes;
}

// The delimiter row's cells before alignment, which widen aligned columns to fit them.
function delimiterCells(layout: Layout, columns: number): string[] {
	const delimiters: string[] = [];

	for (let column = 0; column < columns; column++) {
		const code = layout.align[column];
		const before = code === 'c' || code === 'l' ? ':' : '';
		const after = code === 'c' || code === 'r' ? ':' : '';

		delimiters.push(before + '-' + after);

		if (layout.aligned) {
			layout.longest[column] = Math.max(layout.longest[column], before.length + 1 + after.length);
		}
	}

	return delimiters;
}

// What aligning adds (padding, dashes, the space in empty cells), counted before any of it is allocated.
function alignCost(layout: Layout, rows: string[][], rowSizes: number[][]): number {
	let added = 0;

	for (let r = 0; r < rows.length; r++) {
		for (let column = 0; column < Math.max(1, rows[r].length); column++) {
			const cell = rows[r][column] ?? '';
			const size = layout.longest[column] - (r === 1 ? cell.length : rowSizes[r][column] || 0);

			// NaN for the one cell of a table without columns, which gets no padding.
			if (size > 0) {
				added += size;
			}

			if (layout.padding && !cell) {
				added++;
			}
		}
	}

	return added;
}

function tableLine(layout: Layout, row: string[], sizes: number[]): string {
	let line = '|';

	for (let column = 0; column < Math.max(1, row.length); column++) {
		const cell = row[column] ?? '';

		if (layout.padding && (layout.aligned || cell)) {
			line += ' ';
		}

		line += layout.aligned
			? alignCell(cell, layout.longest[column] - (sizes[column] || 0), layout.align[column])
			: cell;

		if (layout.padding) {
			line += ' ';
		}

		line += '|';
	}

	return line;
}

function alignCell(cell: string, size: number, code: string | undefined): string {
	if (code === 'r') {
		return ' '.repeat(size) + cell;
	}

	if (code !== 'c') {
		return cell + ' '.repeat(size);
	}

	// markdown-table's expression, which `repeat` truncates the same way for a fractional `stringLength`.
	const half = size / 2;

	return ' '.repeat(size % 2 ? half + 0.5 : half) + cell + ' '.repeat(size % 2 ? half - 0.5 : half);
}
