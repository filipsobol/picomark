import { REVERSE_SOLIDUS, VERTICAL_LINE } from '../common/chars.ts';
import { CELL, NO_ALIGN, ROW, TABLE } from '../common/kinds.ts';
import { trimEnd, trimInline, sourceOffset } from './shared.ts';
import type { Block, BlockData } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { InlineRenderer } from '../render/inline.ts';
import type { HtmlRenderer } from '../render/tree.ts';
import type { Tree } from '../tree/arena.ts';
import type { InlineBuilder } from '../tree/inline-tree.ts';
import type { Anchors } from './shared.ts';

const DELIMITER_CELL = /[ \t]*(:?)-+(:?)[ \t]*(?:\||$)/y;
// Start tags by alignment, and the end tag. Whole literals avoid building tag strings for every cell.
const TH: Record<string, string> = {
	l: '<th align="left">',
	c: '<th align="center">',
	r: '<th align="right">',
	n: '<th>',
	end: '</th>\n',
};
const TD: typeof TH = {
	l: '<td align="left">',
	c: '<td align="center">',
	r: '<td align="right">',
	n: '<td>',
	end: '</td>\n',
};

function cellEnd(text: string, start: number, end: number): number {
	for (let i = start; i < end; i++) {
		const code = text.charCodeAt(i);

		if (code === VERTICAL_LINE) {
			return i;
		}

		if (code === REVERSE_SOLIDUS) {
			i++;
		}
	}

	return end;
}

function rowStart(text: string, start: number): number {
	return text.charCodeAt(start) === VERTICAL_LINE ? start + 1 : start;
}

function countCells(text: string, start: number, end: number): number {
	const stop = trimEnd(text, start, end);
	let cells = 0;

	for (let pos = rowStart(text, start); pos < stop; pos = cellEnd(text, pos, stop) + 1) {
		cells++;
	}

	return cells;
}

// Returns one alignment letter per column (`l`, `c`, `r` or `n`), or '' if the line isn't a delimiter row.
export function delimiterRow(text: string, start: number, end: number): string {
	const row = text.slice(rowStart(text, start), trimEnd(text, start, end));
	let aligns = '';

	DELIMITER_CELL.lastIndex = 0;

	while (DELIMITER_CELL.lastIndex < row.length) {
		const match = DELIMITER_CELL.exec(row);

		if (!match) {
			return '';
		}

		if (match[1]) {
			aligns += match[2] ? 'c' : 'l';
		} else {
			aligns += match[2] ? 'r' : 'n';
		}
	}

	return aligns;
}

function tableRow(inline: InlineRenderer, before: string, table: string, aligns: string, start: number): string {
	const tags = start === 0 ? TH : TD;
	// Bound both searches to this row, including when a short row has no pipes.
	const text = table.slice(start, trimEnd(table, start, table.indexOf('\n', start)));
	const escaped = text.includes('\\|');
	let html = before + '<tr>\n';
	let pos = rowStart(text, 0);

	for (let column = 0; column < aligns.length; column++) {
		if (pos >= text.length) {
			html += emptyCells(aligns, column, tags);
			break;
		}

		const pipe = escaped ? cellEnd(text, pos, text.length) : text.indexOf('|', pos);
		const stop = pipe < 0 ? text.length : pipe;
		const cell = text.slice(pos, trimEnd(text, pos, stop));

		html = inline.render(html + tags[aligns[column]], escaped ? cell.replaceAll('\\|', '|') : cell) + tags.end;
		pos = stop + 1;
	}

	return html + '</tr>\n';
}

// The cells that a short row lacks from `column` on, as one flat string: adding them up takes much more memory.
function emptyCells(aligns: string, column: number, tags: typeof TH): string {
	return aligns.slice(column).replaceAll(/./g, (align) => tags[align] + tags.end);
}

export function tableStart(blocks: Blocks, start: number, end: number): boolean {
	const aligns = delimiterRow(blocks.source, start, end);

	if (!aligns) {
		return false;
	}

	const data = blocks.data;
	const paragraph = blocks.tip;
	const header = data.count(paragraph);
	// Read the header from the source: reading the accumulated text would flatten it on every attempt.
	const line = data.lastLineSource(paragraph);
	const lineEnd = line + data.textLength(paragraph) - 1 - header;

	if (countCells(blocks.source, line, lineEnd) !== aligns.length) {
		return false;
	}

	data.setTable(header === 0 ? paragraph : splitTable(blocks, paragraph, line, lineEnd), line, aligns);

	return true;
}

function splitTable(blocks: Blocks, paragraph: Block, line: number, lineEnd: number): Block {
	const data = blocks.data;
	const header = data.count(paragraph);
	// Read before closing the paragraph, which moves its base past definitions and task markers, and which frees its
	// fields for the table if it held only definitions.
	const base = data.base(paragraph);
	const anchors = data.anchors(paragraph);

	data.cutText(paragraph, 0, header);
	blocks.tree?.splitTable(blocks, paragraph, anchors, base + header);
	blocks.close(blocks.stack.length - 1);

	const table = blocks.push(TABLE, line);

	data.appendLine(table, line, lineEnd);

	data.setBase(table, base + header);
	data.setAnchors(table, anchors);

	return table;
}

// Appends the rows of a table to `before`, without its own tags.
export function renderTable(inline: InlineRenderer, before: string, text: string, aligns: string): string {
	let line = text.indexOf('\n') + 1;
	let html = tableRow(inline, before + '<thead>\n', text, aligns, 0) + '</thead>\n';

	if (line === text.length) {
		return html;
	}

	html += '<tbody>\n';

	for (; line < text.length; line = text.indexOf('\n', line) + 1) {
		inline.budget.fit(html.length);
		html = tableRow(inline, html, text, aligns, line);
	}

	return html + '</tbody>\n';
}

export function enterTable(renderer: HtmlRenderer, n: number): void {
	renderer.html += renderer.open(n, '<table>\n') + (renderer.tree.first(n) ? '<thead>\n' : '');
}

export function enterRow(renderer: HtmlRenderer, n: number): void {
	renderer.columns.push(0);
	renderer.html += renderer.open(n, '<tr>\n');
}

export function enterCell(renderer: HtmlRenderer, n: number): boolean {
	const tree = renderer.tree;
	const row = tree.parent(n);

	// Like remark-rehype, a cell that a plugin put outside a row is a `td`.
	if (tree.kind(row) !== ROW) {
		renderer.html += renderer.open(n, TD.n);

		return true;
	}

	const aligns = rowAligns(tree, row);
	const tags = cellTags(tree, n);
	const columns = renderer.columns;
	const column = columns[columns.length - 1];

	// Like cmark-gfm, cells beyond the delimiter row's are dropped.
	if (aligns !== undefined && column >= aligns.length) {
		return false;
	}

	columns[columns.length - 1]++;

	// The `align` attribute, between `<th` or `<td` and `>`.
	const attribute = tags[aligns?.[column] ?? 'n'].slice(3, -1);

	renderer.html += renderer.open(n, tags.n, renderer.sets(n, 'align') ? '' : attribute);

	return true;
}

export function exitTable(renderer: HtmlRenderer, n: number): void {
	const tree = renderer.tree;

	const first = tree.first(n);

	if (first) {
		renderer.html += tree.next(first) ? '</tbody>\n' : '</thead>\n';
	}

	renderer.html += renderer.close(n, '</table>\n');
}

export function exitRow(renderer: HtmlRenderer, n: number): void {
	const tree = renderer.tree;
	const aligns = rowAligns(tree, n) ?? '';
	const tags = cellTags(tree, n);

	renderer.html += emptyCells(aligns, renderer.columns.pop()!, tags) + renderer.close(n, '</tr>\n');
}

export function exitCell(renderer: HtmlRenderer, n: number): void {
	renderer.html += renderer.close(n, cellTags(renderer.tree, n).end);
}

function cellTags(tree: Tree, n: number): typeof TH {
	const row = tree.kind(n) === ROW ? n : tree.parent(n);

	return tree.kind(row) !== ROW || tree.prev(row) ? TD : TH;
}

// One alignment letter per column, or undefined if `row` keeps its own number of cells: its table has no `align`, or a
// plugin put it outside a table.
export function rowAligns(tree: Tree, row: number): string | undefined {
	const table = tree.parent(row);

	return tree.kind(table) === TABLE && !(tree.flags(table) & NO_ALIGN) ? tree.value(table) : undefined;
}

// GFM unescapes pipes before inline parsing; `anchors` gets the shifted offsets mapped back to the source.
function unescapePipes(value: string, anchors: number[], block: Anchors, offset: number): string {
	let unescaped = '';
	let from = 0;

	for (let at = value.indexOf('\\|'); at !== -1; at = value.indexOf('\\|', at + 2)) {
		unescaped += value.slice(from, at);
		anchors.push(unescaped.length, sourceOffset(block, offset + at + 1));
		from = at + 1;
	}

	return unescaped + value.slice(from);
}

export function buildTable(tree: Tree, inline: InlineBuilder, data: BlockData, table: Block, parent: number): void {
	const text = data.text(table);
	const base = data.base(table);
	const lines = data.anchors(table);

	for (let line = 0; line < text.length;) {
		const lineEnd = text.indexOf('\n', line);
		const end = trimEnd(text, line, lineEnd);
		// Like remark, rows and their last cells take trailing whitespace.
		const rowEnd = sourceOffset(lines, base + lineEnd - 1) + 1;
		const row = tree.makeNode(ROW, 0, sourceOffset(lines, base + line), rowEnd);

		tree.append(parent, row);

		for (let pos = rowStart(text, line); pos < end;) {
			const stop = cellEnd(text, pos, end);
			// Like remark, a cell starts at its leading pipe.
			const cellStart = pos > line ? pos - 1 : pos;
			const cell = tree.makeNode(
				CELL,
				0,
				sourceOffset(lines, base + cellStart),
				stop >= end - 1 ? rowEnd : sourceOffset(lines, base + stop - 1) + 1,
			);

			tree.append(row, cell);

			const anchors = [0, sourceOffset(lines, base + pos)];
			const value = unescapePipes(text.slice(pos, stop), anchors, lines, base + pos);

			inline.build(trimInline(value), cell, anchors, 0);
			pos = stop + 1;
		}

		// Like remark, a row of a lone pipe has one empty cell.
		if (!tree.first(row)) {
			tree.append(row, tree.makeNode(CELL, 0, tree.start(row), rowEnd));
		}

		line = lineEnd + 1;
	}
}
