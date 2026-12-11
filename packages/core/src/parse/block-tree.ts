import { FENCE, HTML } from '../common/kinds.ts';
import { HTML_BLOCK_TAG } from '../syntax/raw-html.ts';
import type { Block } from './block-data.ts';
import type { Blocks } from './block.ts';

export function addAnchors(blocks: Blocks, block: Block): void {
	const data = blocks.data;
	const anchor = data.base(block) + data.lastLine(block);
	const { anchors } = data.anchors(block);

	if (anchors === null) {
		// Array literals for the first line: an empty array would grow to 17 slots for these two.
		data.setAnchors(block, { anchors: [anchor, blocks.first] });

		return;
	}

	anchors.push(anchor, blocks.first);
}

// Open blocks contain a line with content; fences and raw HTML that only a closing tag ends also keep blank lines, like
// remark. A line of only quote markers extends the innermost quote it continues. Only the deepest block that extends is
// stamped; `close` passes the stamp up.
export function stamp(blocks: Blocks, end: number): void {
	const kind = blocks.tipKind;
	const content =
		blocks.first !== end ||
		blocks.data.size > blocks.lineBlocks ||
		kind === FENCE ||
		(kind === HTML && blocks.data.htmlType(blocks.tip) < HTML_BLOCK_TAG);
	const depth = content ? blocks.stack.length - 1 : blocks.quotes.at(-1);

	if (depth !== undefined) {
		blocks.stamps[depth] = end;
	}
}

// Passes the tip's stamp to its parent, so that the tip's `stop` can move back.
export function unstamp(blocks: Blocks): void {
	const top = blocks.stack.length - 1;

	if (blocks.stamps[top - 1] < blocks.stamps[top]) {
		blocks.stamps[top - 1] = blocks.stamps[top];
	}

	blocks.stamps[top] = 0;
}

export function parseLastLine(blocks: Blocks, start: number): void {
	const source = blocks.source;

	if (start < source.length) {
		blocks.line(start, source.length);
		stamp(blocks, source.length);
	}

	const kind = blocks.tipKind;

	// Like remark, an unclosed fence or raw HTML that only a closing tag ends takes the rest of the document. Unless a
	// quote is open: quotes don't continue onto the empty last line.
	if (
		blocks.quotes.length === 0 &&
		(kind === FENCE || (kind === HTML && blocks.data.htmlType(blocks.tip) < HTML_BLOCK_TAG))
	) {
		for (const block of blocks.stack) {
			blocks.data.setStop(block, source.length);
		}
	}
}
