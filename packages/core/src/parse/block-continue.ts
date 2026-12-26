import { DOLLAR_SIGN, GREATER_THAN_SIGN } from '../common/chars.ts';
import { CODE, DIRECTIVE, FENCE, FOOTNOTE, HTML, ITEM, LIST, PARAGRAPH, QUOTE, TABLE } from '../common/kinds.ts';
import { isFenceEnd } from '../syntax/code.ts';
import { HTML_BLOCK_TAG, HTML_END } from '../syntax/raw-html.ts';
import { MIN_FENCE_LENGTH, MIN_MATH_FENCE_LENGTH, isSpace, letter, TAB_WIDTH } from '../syntax/shared.ts';
import type { KindOf } from '../common/kinds.ts';
import type { Block } from './block-data.ts';
import type { Blocks } from './block.ts';

// Returns the depth of the first block that doesn't continue, or 0 if the line closed a fence.
export function continueContainers(blocks: Blocks): number {
	const source = blocks.source;
	const data = blocks.data;
	const end = blocks.end;
	const lastQuote = blocks.quotes.length === 0 ? 0 : blocks.quotes[blocks.quotes.length - 1];
	let depth = 1;

	for (; depth < blocks.stack.length; depth++) {
		// On a blank rest of the line, the containers after the last quote continue without consuming anything.
		if (blocks.pos === end && depth > lastQuote) {
			depth = blocks.stack.length - 1;
		}

		const block = blocks.stack[depth];
		const indent = blocks.firstCol - blocks.col;
		const blank = blocks.first === end;

		const kind = data.kind(block);

		switch (kind) {
			case QUOTE:
				if (indent >= TAB_WIDTH || source.charCodeAt(blocks.first) !== GREATER_THAN_SIGN) {
					break;
				}

				skipQuoteMarker(blocks);
				continue;
			case LIST:
				continue;
			case ITEM:
				// A blank line ends an empty item, however far it's indented.
				if (!(blank && data.last(block) === 0) && continueIndented(blocks, data.indent(block), indent, blank)) {
					continue;
				}

				break;
			case FOOTNOTE:
			case CODE:
				if (continueIndented(blocks, TAB_WIDTH, indent, blank)) {
					continue;
				}

				break;
			case PARAGRAPH:
			case TABLE:
				if (!blank) {
					continue;
				}

				break;
			case FENCE:
			case DIRECTIVE:
				if (indent >= TAB_WIDTH || !isFenceEnd(blocks, block)) {
					blocks.advance(Math.min(indent, data.indent(block)));
					continue;
				}

				data.setStop(block, end);
				blocks.close(depth);

				return 0;
			case HTML:
				if (!blank || data.count(block) < HTML_BLOCK_TAG || blocks.syntax?.rawHtml?.continues(blocks, block)) {
					continue;
				}

				break;
			default:
				// These never continue on the next line.
				kind satisfies KindOf<'root' | 'heading' | 'thematicBreak' | 'definition'>;
		}

		break;
	}

	return depth;
}

export function skipQuoteMarker(blocks: Blocks): void {
	blocks.skipIndent();
	blocks.advance(1);

	if (isSpace(blocks.source.charCodeAt(blocks.pos))) {
		blocks.advance(1);
	}

	blocks.scanIndent();
}

function continueIndented(blocks: Blocks, width: number, indent: number, blank: boolean): boolean {
	if (indent >= width) {
		blocks.advance(width);
	} else if (blank) {
		blocks.skipIndent();
	} else {
		return false;
	}

	return true;
}

// Appends the lines from `start` on that can't end the open paragraph, fence or HTML block, as `line` would one by one,
// and returns the start of the next line that `line` must see. Each search starts where the last one stopped, so this
// stays linear. `parse` calls it for blocks at the top level and without `\r`, where the lines are one slice of the
// source, so that their positions follow from the first one's, and `start - 1` is the line feed before `start`.
export function skipLines(blocks: Blocks, start: number): number {
	const data = blocks.data;
	const block = blocks.tip;
	const kind = data.kind(block);
	const source = blocks.source;

	// Appends nothing yet: whether the text can stay one slice of the source.
	if (!data.extendText(block, start, start)) {
		return start;
	}

	if (kind === PARAGRAPH) {
		return skipParagraphLines(blocks, block, start);
	}

	let end = '';

	if (kind === FENCE && data.indent(block) === 0) {
		const marker = data.marker(block);

		// The shortest fence: `line` checks the length.
		end = String.fromCharCode(marker).repeat(marker === DOLLAR_SIGN ? MIN_MATH_FENCE_LENGTH : MIN_FENCE_LENGTH);
	} else if (kind === HTML) {
		end = HTML_END[data.count(block)];
	}

	if (end === '') {
		return start;
	}

	// The line with the next possible end, which `line` checks. Without one, all the lines with a line feed: `parse` takes a
	// last line without one.
	const found = source.indexOf(end, start);
	const stop = source.lastIndexOf('\n', found === -1 ? source.length : found) + 1;

	data.extendText(block, start, stop);

	return stop;
}

// Only lines that start with a letter, as no block that can end a paragraph does.
function skipParagraphLines(blocks: Blocks, paragraph: Block, start: number): number {
	const source = blocks.source;
	let last = start;
	let stop = start;

	while (stop < source.length && letter(source.charCodeAt(stop))) {
		const end = source.indexOf('\n', stop);

		if (end === -1) {
			break;
		}

		if (isSpace(source.charCodeAt(end - 1))) {
			blocks.lineSpace = true;
		}

		last = stop;
		stop = end + 1;
	}

	if (stop !== start) {
		blocks.data.extendText(paragraph, start, last);
		blocks.data.appendParagraphLine(paragraph, last, stop - 1);
	}

	return stop;
}
