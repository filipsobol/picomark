import { FENCE, HTML } from '../common/kinds.ts';
import { HTML_BLOCK_TAG } from '../syntax/raw-html.ts';
import { skipSpace, sourceOffset } from '../syntax/shared.ts';
import type { Anchors } from '../syntax/shared.ts';
import type { Block } from './block-data.ts';
import type { Blocks } from './block.ts';

export type Definition = {
	block: Block;
	label: string;
	key: string;
	url: string;
	title: string | null;
	start: number;
	end: number;
};

// What only trees need from the block parser: source positions and definitions. `/lite` parses without it, so its bundles
// leave it out: the parser and the syntax modules may import only its type.
export class BlockTree {
	readonly definitions: Definition[] = [];
	// By stack position, the end of the last line that `stamp` extended the block there to.
	private readonly stamps: number[] = [0];

	open(depth: number): void {
		this.stamps[depth] = 0;
	}

	// `depth` is where `block` was on the stack.
	close(blocks: Blocks, block: Block, depth: number): void {
		// A line that extended a block also extended its parent.
		const stamped = this.stamps[depth];

		if (blocks.data.stop(block) < stamped) {
			blocks.data.setStop(block, stamped);
		}

		if (this.stamps[depth - 1] < stamped) {
			this.stamps[depth - 1] = stamped;
		}
	}

	paragraphLine(blocks: Blocks, block: Block): void {
		const data = blocks.data;
		const anchor = data.base(block) + data.count(block);
		const { anchors } = data.anchors(block);

		if (anchors === null) {
			// Array literals for the first line: an empty array would grow to 17 slots for these two.
			data.setAnchors(block, { anchors: [anchor, blocks.first] });

			return;
		}

		anchors.push(anchor, blocks.first);
	}

	tableLine({ data, first }: Blocks, table: Block): void {
		data.anchors(table).anchors!.push(data.base(table) + data.textLength(table), first);
	}

	// The last line of the open `paragraph`, from `header` in its inline text, becomes the header of a table.
	splitTable(blocks: Blocks, paragraph: Block, anchors: Anchors, header: number): void {
		const top = blocks.stack.length - 1;

		// The stamp goes to the parent, so that the paragraph's `stop` can move back.
		if (this.stamps[top - 1] < this.stamps[top]) {
			this.stamps[top - 1] = this.stamps[top];
		}

		this.stamps[top] = 0;
		blocks.data.setStop(paragraph, sourceOffset(anchors, header - 1));
	}

	// `start` and `end` are offsets in the inline text of `definition.block`.
	define({ data }: Blocks, definition: Definition): void {
		const { block, start, end } = definition;
		const anchors = data.anchors(block);
		const base = data.base(block);

		definition.start = sourceOffset(anchors, base + start);
		definition.end = sourceOffset(anchors, base + end - 1) + 1;
		this.definitions.push(definition);
	}

	// `block` is what's left of `text` after the definitions up to `start`.
	cutDefinitions({ data }: Blocks, block: Block, text: string, start: number): void {
		const base = data.base(block);

		data.setBase(block, base + start);

		if (start < text.length) {
			data.setStart(block, sourceOffset(data.anchors(block), base + skipSpace(text, start)));
		}
	}

	// Open blocks contain a line with content; fences and raw HTML that only a closing tag ends also keep blank lines,
	// like remark. A line of only quote markers extends the innermost quote it continues. Only the deepest block that
	// extends is stamped; `close` passes the stamp up.
	stamp(blocks: Blocks, end: number): void {
		const content = blocks.first !== end || blocks.data.size > blocks.lineBlocks || keepsBlankLines(blocks);
		const depth = content ? blocks.stack.length - 1 : blocks.quotes.at(-1);

		if (depth !== undefined) {
			this.stamps[depth] = end;
		}
	}

	// Like remark, an unclosed fence or raw HTML that only a closing tag ends takes the rest of the document. Unless a
	// quote is open: quotes don't continue onto the empty last line.
	end(blocks: Blocks): void {
		if (blocks.quotes.length === 0 && keepsBlankLines(blocks)) {
			for (const block of blocks.stack) {
				blocks.data.setStop(block, blocks.source.length);
			}
		}
	}
}

function keepsBlankLines({ data, tip, tipKind }: Blocks): boolean {
	return tipKind === FENCE || (tipKind === HTML && data.count(tip) < HTML_BLOCK_TAG);
}
