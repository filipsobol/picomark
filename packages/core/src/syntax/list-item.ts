import { ASTERISK, DIGIT_ZERO, FULL_STOP, HYPHEN_MINUS, PLUS_SIGN, RIGHT_PARENTHESIS } from '../common/chars.ts';
import { ITEM, LIST, NO_START } from '../common/kinds.ts';
import { MAX_ORDERED_DIGITS, TAB_WIDTH, digit, isSpace, skipSpace } from './shared.ts';
import type { Blocks } from '../parse/block.ts';

export function isOrdered(marker: number): boolean {
	return marker === FULL_STOP || marker === RIGHT_PARENTHESIS;
}

export function listAttributes(ordered: boolean, start: number, task: boolean): string {
	return (
		(ordered && start !== 1 && start !== NO_START ? ' start="' + start + '"' : '') +
		(task ? ' class="contains-task-list"' : '')
	);
}

export function mayStartListItem(code: number): boolean {
	return digit(code) || code === HYPHEN_MINUS || code === PLUS_SIGN || code === ASTERISK;
}

// `mayStartListItem` must hold at `blocks.first`.
export function listItemStart(blocks: Blocks, depth: number, parentDepth: number, interrupt: boolean): boolean {
	const source = blocks.source;
	const first = blocks.first;
	const end = blocks.end;
	const indent = blocks.firstCol - blocks.col;
	let stop = first;
	let number = 0;

	while (stop - first < MAX_ORDERED_DIGITS && digit(source.charCodeAt(stop))) {
		number = number * 10 + source.charCodeAt(stop) - DIGIT_ZERO;
		stop++;
	}

	const ordered = stop !== first;
	const marker = source.charCodeAt(stop);
	const after = stop + 1;

	if (
		(ordered && !isOrdered(marker)) ||
		(after !== end && !isSpace(source.charCodeAt(after))) ||
		(interrupt && ((ordered && number !== 1) || skipSpace(source, after) === end))
	) {
		return false;
	}

	const parent = blocks.stack[depth - 1];
	const sameList = blocks.data.kind(parent) === LIST && blocks.data.marker(parent) === marker;

	blocks.close(sameList ? depth : parentDepth);

	if (!sameList) {
		blocks.data.setList(blocks.push(LIST, first), marker, number);
	}

	openItem(blocks, first, after, indent);

	return true;
}

function openItem(blocks: Blocks, first: number, after: number, indent: number): void {
	const end = blocks.end;

	blocks.skipIndent();
	blocks.advance(after - first);
	blocks.scanIndent();

	let padding = blocks.firstCol - blocks.col;
	const empty = blocks.first === end;

	blocks.emptyItem = empty;

	if (!padding || padding > TAB_WIDTH || empty) {
		padding = 1;

		if (blocks.pos < end) {
			blocks.advance(1);
		}
	} else {
		blocks.skipIndent();
	}

	blocks.data.setItemIndent(blocks.push(ITEM, first), indent + after - first + padding);
	blocks.scanIndent();
}
