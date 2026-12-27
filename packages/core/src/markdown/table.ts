// Derived from markdown-table and mdast-util-gfm-table (MIT, © Titus Wormer); see LICENSE.
// Lays out GFM tables like remark-gfm, which uses markdown-table with `fillRows: false`.
import { spendAlignment } from '../common/budget.ts';
import { describe } from '../common/describe.ts';
import type { Budget } from '../common/budget.ts';
import type { Settings } from './options.ts';

// `align` has one letter per column (`l`, `c`, `r` or `n`).
export function markdownTable(cells: string[][], align: string, settings: Settings, budget: Budget): string {
	const widest = cells.reduce((most, row) => Math.max(most, row.length), 0);
	const head = cells[0] ?? [];

	// The header row has a cell for each `align` entry, or else for each column of the widest row.
	while (cells.length && head.length < (align.length || widest)) {
		head.push('');
	}

	const delimiters: string[] = [];

	for (let column = 0; column < Math.max(widest, head.length); column++) {
		const code = align[column];

		delimiters.push((code === 'c' || code === 'l' ? ':' : '') + '-' + (code === 'c' || code === 'r' ? ':' : ''));
	}

	// The width of each column.
	const longest = delimiters.map((delimiter) => delimiter.length);
	const sizes = settings.tablePipeAlign ? cells.map((row) => widths(row, settings.stringLength, longest)) : [];
	// Padding every cell to its column's widest cell lets one wide cell over many short rows multiply the input, so a
	// table whose aligned size the budget can't pay for is written unaligned, as with `tablePipeAlign: false`.
	const aligned =
		settings.tablePipeAlign &&
		spendAlignment(budget, (cells.length + 1) * longest.reduce((sum, size) => sum + size, 0));

	const line = (row: string[], rowSizes: number[]) => {
		let result = '|';

		for (let column = 0; column < Math.max(1, row.length); column++) {
			const cell = row[column] ?? '';

			if (settings.tableCellPadding && (aligned || cell)) {
				result += ' ';
			}

			result += aligned ? alignCell(cell, longest[column] - (rowSizes[column] ?? 0), align[column]) : cell;
			result += settings.tableCellPadding ? ' |' : '|';
		}

		return result;
	};

	const lines = cells.map((row, r) => line(row, sizes[r]));
	// Only the delimiters under the header row are written.
	const delimiterRow = delimiters
		.slice(0, head.length)
		.map((delimiter, column) =>
			aligned ? delimiter.replace('-', '-'.repeat(longest[column] - delimiter.length + 1)) : delimiter,
		);

	// A table without rows is its delimiter row of no columns.
	lines.splice(1, 0, line(delimiterRow, longest));

	return lines.join('\n');
}

// The widths of the cells of `row`, which also widen the columns in `longest`.
function widths(row: string[], stringLength: Settings['stringLength'], longest: number[]): number[] {
	return row.map((cell, column) => {
		const size = stringLength(cell);

		if (!(Number.isFinite(size) && size >= 0)) {
			throw new Error(
				`picomark: \`stringLength\` must return a finite, non-negative number, got ${describe(size)}`,
			);
		}

		longest[column] = Math.max(longest[column], size);

		return size;
	});
}

function alignCell(cell: string, size: number, code: string | undefined): string {
	let after = size;

	if (code === 'r') {
		after = 0;
	} else if (code === 'c') {
		after = Math.floor(size / 2);
	}

	return ' '.repeat(size - after) + cell + ' '.repeat(after);
}
