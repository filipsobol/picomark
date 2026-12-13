import {
	ASTERISK,
	COLON,
	DOLLAR_SIGN,
	EQUALS_SIGN,
	GRAVE_ACCENT,
	GREATER_THAN_SIGN,
	HYPHEN_MINUS,
	LEFT_SQUARE_BRACKET,
	LESS_THAN_SIGN,
	LOW_LINE,
	NUMBER_SIGN,
	SPACE,
	TAB,
	TILDE,
	VERTICAL_LINE,
} from '../common/chars.ts';
import {
	CODE,
	DIRECTIVE,
	FENCE,
	FOOTNOTE,
	HTML,
	ITEM,
	LIST,
	PARAGRAPH,
	QUOTE,
	ROOT,
	TABLE,
	containerKind,
} from '../common/kinds.ts';
import { unescapeMarkdown } from '../syntax/character-reference.ts';
import { fenceStart } from '../syntax/code.ts';
import { stripDefinitions } from '../syntax/definition.ts';
import { footnoteStart } from '../syntax/footnote.ts';
import { atxHeadingStart, isSetextUnderline, setextHeading } from '../syntax/heading.ts';
import { listItemStart, mayStartListItem } from '../syntax/list-item.ts';
import { endsHtml, htmlBlockStart } from '../syntax/raw-html.ts';
import { isSpace, lineEnd, TAB_WIDTH, nextLineStart } from '../syntax/shared.ts';
import { tableStart } from '../syntax/table.ts';
import { taskMarker } from '../syntax/task-list.ts';
import { thematicBreakStart } from '../syntax/thematic-break.ts';
import { continueContainers, skipLines, skipQuoteMarker } from './block-continue.ts';
import { BLANK, BlockData, ROOT_BLOCK } from './block-data.ts';
import { addAnchors, parseLastLine, stamp } from './block-tree.ts';
import type { SyntaxHooks } from '../common/syntax.ts';
import type { Reference } from '../syntax/link.ts';
import type { Block } from './block-data.ts';

// How `openBlocks` goes on after `leafStart` found a block: the line is done, the line belongs to the new HTML block, it
// continues in the new container, or a setext underline found only definitions in the paragraph above.
const LINE_DONE = 1;
const LINE_LEAF = 2;
const LINE_CONTAINER = 3;
const LINE_DEFINITIONS = 4;

export type Definition = {
	block: Block;
	label: string;
	key: string;
	url: string;
	title: string | null;
	start: number;
	end: number;
};

function acceptsStarts(kind: number): boolean {
	return kind === PARAGRAPH || kind === ROOT || kind === TABLE || containerKind(kind);
}

function mayStartTable(code: number): boolean {
	return code === VERTICAL_LINE || code === HYPHEN_MINUS || code === COLON;
}

export class Blocks {
	readonly source: string;
	readonly gfm: boolean;
	readonly tree: boolean;
	readonly syntax: SyntaxHooks | undefined;
	readonly refs: Map<string, Reference> = new Map();
	readonly footnotes: Map<string, Block> = new Map();
	readonly data: BlockData;
	readonly stack: Block[] = [ROOT_BLOCK];
	pos = 0;
	end = 0;
	col = 0;
	partial = false;
	first = 0;
	firstCol = 0;
	stableBlank = false;
	// Per line: where the last run of `-`, `*` or `_` that didn't make a thematic break ended.
	failedRuleEnd = 0;
	// Per line: the last list item it opened has no content yet, so a blank rest of the line doesn't mark it as blank.
	emptyItem = false;
	readonly quotes: number[] = [];
	// The positions of the open directives on the stack.
	readonly directives: number[] = [];
	// The tip after the last blank line: the only block on the stack that can have `BLANK` set. The root, whose flags
	// nothing reads, if none has.
	blankTip: Block = ROOT_BLOCK;
	lineSpace = false;
	lineStart = 0;
	lineBlank = false;
	lineBlocks: Block = ROOT_BLOCK;
	// Tree mode: by stack position, the end of the last line that `stamp` extended the block there to.
	readonly stamps: number[] = [0];
	readonly definitions: Definition[] = [];

	constructor(source: string, gfm: boolean, tree = false, syntax?: SyntaxHooks) {
		this.source = source;
		this.gfm = gfm;
		this.tree = tree;
		this.syntax = syntax;
		this.data = new BlockData(source);
	}

	get tip(): Block {
		return this.stack[this.stack.length - 1];
	}

	get tipKind(): number {
		return this.data.kind(this.tip);
	}

	push(kind: number, start: number): Block {
		const block = this.data.add(kind, start, this.tip);

		if (this.tree) {
			this.stamps[this.stack.length] = 0;
		}

		this.stack.push(block);

		return block;
	}

	clearBlank(): void {
		if (this.blankTip === ROOT_BLOCK) {
			return;
		}

		if (this.data.end(this.blankTip) === 0) {
			this.data.setFlag(this.blankTip, BLANK, false);
		}

		this.blankTip = ROOT_BLOCK;
	}

	close(depth: number): void {
		const data = this.data;

		while (this.stack.length > depth) {
			const block = this.stack.pop()!;

			data.close(block);

			if (this.tree) {
				// A line that extended a block also extended its parent.
				const stamped = this.stamps[this.stack.length];

				if (data.stop(block) < stamped) {
					data.setStop(block, stamped);
				}

				if (this.stamps[this.stack.length - 1] < stamped) {
					this.stamps[this.stack.length - 1] = stamped;
				}
			}

			switch (data.kind(block)) {
				case QUOTE:
					this.quotes.pop();
					break;
				case DIRECTIVE:
					this.directives.pop();
					break;
				case PARAGRAPH:
					this.closeParagraph(block);
					break;
				case CODE:
					data.cutText(block, 0, data.codeLength(block));
					break;
				case LIST:
					data.spread(block);
					// A list can carry a blank through its final item to an outer list.
					data.carryBlank(block);
					break;
				case ITEM:
				case FOOTNOTE:
					data.carryBlank(block);
					break;
			}
		}
	}

	closeParagraph(block: Block): void {
		const data = this.data;
		const parent = this.tip;
		const prev = data.prev(block);

		// Definitions are stripped before task markers, so `[ ] [a]: /url` is a task whose text is `[a]: /url`.
		stripDefinitions(this, block);

		if (data.textLength(block) !== 0) {
			if (this.gfm && prev === 0 && data.kind(parent) === ITEM) {
				taskMarker(this, block);
			}

			return;
		}

		// Only definitions: the block stays for `spread`, as in remark, and for the place of its definitions in trees.
		data.setDefinitions(block);
	}

	scanIndent(): void {
		// Consuming part of a tab changes the cursor column, not the end of the run.
		if (this.pos <= this.first) {
			return;
		}

		let pos = this.pos;
		let col = this.col;

		while (pos < this.end) {
			const code = this.source.charCodeAt(pos);

			if (code === SPACE) {
				col++;
			} else if (code === TAB) {
				col += TAB_WIDTH - (col % TAB_WIDTH);
			} else {
				break;
			}

			pos++;
		}

		this.first = pos;
		this.firstCol = col;
	}

	skipIndent(): void {
		this.pos = this.first;
		this.col = this.firstCol;
		this.partial = false;
	}

	advance(columns: number): void {
		if (!columns) {
			return;
		}

		for (let left = columns; left > 0;) {
			const code = this.source.charCodeAt(this.pos);
			const width = code === TAB ? TAB_WIDTH - (this.col % TAB_WIDTH) : 1;

			if (width > left) {
				this.col += left;
				this.partial = true;

				return;
			}

			this.pos++;
			this.col += width;
			left -= width;
		}

		this.partial = false;
	}

	paragraphLine(block: Block): void {
		this.data.appendParagraphLine(block, this.first, this.end);

		if (isSpace(this.source.charCodeAt(this.end - 1))) {
			this.lineSpace = true;
		}

		if (this.tree) {
			addAnchors(this, block);
		}
	}

	appendRest(block: Block): void {
		if (!this.partial) {
			this.data.appendLine(block, this.pos, this.end);

			return;
		}

		const tab = ' '.repeat(TAB_WIDTH - (this.col % TAB_WIDTH));

		this.data.appendText(block, tab + this.source.slice(this.pos + 1, this.end) + '\n');
	}

	line(start: number, end: number): void {
		this.lineStart = start;
		this.lineBlocks = this.data.size;
		this.pos = start;
		this.end = end;
		this.col = 0;
		this.partial = false;
		this.first = -1;
		this.scanIndent();

		const lineBlank = this.first === end;

		this.lineBlank = lineBlank;

		if (this.stableBlank) {
			if (lineBlank) {
				return;
			}

			this.stableBlank = false;
		}

		let depth = continueContainers(this);

		if (depth !== 0) {
			// Unlike out of block quotes, paragraphs don't continue lazily out of a directive.
			if (this.directives.length !== 0 && this.directives.at(-1)! >= depth) {
				this.close(depth);
			}

			depth = this.openBlocks(depth);
		}

		if (depth !== 0) {
			this.addLine(depth);
		}
	}

	// Returns the new depth, or 0 if the line is done.
	openBlocks(from: number): number {
		const source = this.source;
		const end = this.end;
		let depth = from;
		let kind = this.data.kind(this.stack[depth - 1]);
		// A setext underline after only definitions still can't start an empty list item, as in cmark.
		let afterDefinitions = false;

		this.emptyItem = false;
		this.failedRuleEnd = this.lineStart;

		while (this.first !== end && acceptsStarts(kind)) {
			const first = this.first;
			const code = source.charCodeAt(first);
			const indent = this.firstCol - this.col;
			const interrupt = kind === PARAGRAPH;
			// New blocks replace an open list, paragraph or table.
			const parentDepth = interrupt || kind === LIST || kind === TABLE ? depth - 1 : depth;

			if (indent >= TAB_WIDTH) {
				return this.indentedCodeStart(depth, parentDepth, interrupt);
			}

			if (code === GREATER_THAN_SIGN) {
				this.close(parentDepth);
				this.push(QUOTE, first);
				kind = QUOTE;
				depth = this.stack.length;
				this.quotes.push(depth - 1);
				skipQuoteMarker(this);
				continue;
			}

			const started = this.leafStart(depth, parentDepth, interrupt);

			if (started === LINE_DONE) {
				return 0;
			}

			if (started !== 0) {
				kind = this.tipKind;
				depth = this.stack.length;

				if (started === LINE_LEAF) {
					break;
				}

				if (started === LINE_DEFINITIONS) {
					afterDefinitions = true;
				}

				continue;
			}

			if (mayStartListItem(code) && listItemStart(this, depth, parentDepth, interrupt || afterDefinitions)) {
				kind = ITEM;
				depth = this.stack.length;
				continue;
			}

			if (interrupt && this.gfm && mayStartTable(code) && tableStart(this, first, end)) {
				return 0;
			}

			// Content that no item took ends the list.
			return kind === LIST ? parentDepth : depth;
		}

		return depth;
	}

	// Indented code can't interrupt a paragraph, also not one this line would continue lazily.
	indentedCodeStart(depth: number, parentDepth: number, interrupt: boolean): number {
		if (interrupt || (depth < this.stack.length && this.tipKind === PARAGRAPH)) {
			return depth;
		}

		this.close(parentDepth);

		// Like remark, code starts after a tab that a container partly used.
		const start = this.partial ? this.pos + 1 : this.pos;

		this.advance(TAB_WIDTH);
		this.scanIndent();
		this.push(CODE, start);

		return this.stack.length;
	}

	// Outside `openBlocks` so that the first block of each kind deoptimizes only this function. Returns 0 if nothing
	// starts, or how `openBlocks` goes on.
	leafStart(depth: number, parentDepth: number, interrupt: boolean): number {
		const source = this.source;
		const first = this.first;
		const end = this.end;
		const code = source.charCodeAt(first);

		switch (code) {
			case NUMBER_SIGN:
				return atxHeadingStart(this, parentDepth, first, end) ? LINE_DONE : 0;
			case GRAVE_ACCENT:
			case TILDE:
			case DOLLAR_SIGN:
				return fenceStart(this, parentDepth, first, end, code) ? LINE_DONE : 0;
			case LESS_THAN_SIGN: {
				// A type 7 start can't interrupt a paragraph, also not one this line would continue lazily (spec, laziness).
				const lazy = depth < this.stack.length && this.tipKind === PARAGRAPH;

				return htmlBlockStart(this, parentDepth, first, end, interrupt || lazy) ? LINE_LEAF : 0;
			}
			case COLON:
				return this.syntax?.[DIRECTIVE]?.start(this, parentDepth, unescapeMarkdown) ? LINE_DONE : 0;
			case EQUALS_SIGN:
			case HYPHEN_MINUS:
				if (interrupt && isSetextUnderline(source, first, end)) {
					return setextHeading(this, depth, code) ? LINE_DONE : LINE_DEFINITIONS;
				}

				return code === HYPHEN_MINUS && thematicBreakStart(this, parentDepth, first, end, code) ? LINE_DONE : 0;
			case ASTERISK:
			case LOW_LINE:
				return thematicBreakStart(this, parentDepth, first, end, code) ? LINE_DONE : 0;
			case LEFT_SQUARE_BRACKET:
				return this.gfm && footnoteStart(this, parentDepth, first, end) ? LINE_CONTAINER : 0;
			default:
				return 0;
		}
	}

	addLine(depth: number): void {
		const end = this.end;
		const blank = this.first === end;

		if (!blank && depth < this.stack.length && this.tipKind === PARAGRAPH) {
			this.paragraphLine(this.tip);

			return;
		}

		this.close(depth);
		this.clearBlank();

		const data = this.data;
		const block = this.tip;
		const kind = data.kind(block);

		if (blank) {
			this.markBlank(block, kind);
		}

		switch (kind) {
			case CODE:
				this.appendRest(block);

				if (!blank) {
					data.setCodeLength(block, data.textLength(block));
				}

				break;
			case FENCE:
				this.appendRest(block);
				break;
			case HTML:
				this.appendRest(block);

				if (endsHtml(data.htmlType(block), this.source, this.pos, end)) {
					if (this.tree) {
						data.setStop(block, end);
					}

					this.close(this.stack.length - 1);
				}

				break;
			case PARAGRAPH:
				this.paragraphLine(block);
				break;
			case TABLE:
				if (this.tree) {
					const offset = data.base(block) + data.textLength(block);

					data.anchors(block).anchors!.push(offset, this.first);
				}

				data.appendLine(block, this.first, end);
				break;
			default:
				if (!blank) {
					this.paragraphLine(this.push(PARAGRAPH, this.first));
				}
		}
	}

	markBlank(block: Block, kind: number): void {
		const data = this.data;
		const last = data.last(block);

		if (last !== 0) {
			data.setFlag(last, BLANK);
		}

		if (kind !== QUOTE && kind !== FENCE && kind !== DIRECTIVE && !this.emptyItem) {
			data.setFlag(block, BLANK);
			this.blankTip = block;
		}

		// A whitespace-only line removes unmatched quotes. The surviving lists and footnotes need no further blank-line
		// bookkeeping unless their last item is empty.
		this.stableBlank =
			this.lineBlank && (kind === ROOT || kind === LIST || kind === FOOTNOTE || (kind === ITEM && last !== 0));
	}

	// `lines`, if given, collects the offset where each line starts.
	parse(from: number, lines?: number[]): void {
		const source = this.source;
		const cr = source.includes('\r');
		let start = 0;

		if (lines) {
			for (let pos = lineEnd(source, 0, cr); pos !== -1 && pos < from; pos = lineEnd(source, start, cr)) {
				start = nextLineStart(source, pos);
				lines.push(start);
			}
		}

		start = from;

		for (let pos = lineEnd(source, from, cr); pos !== -1; pos = lineEnd(source, start, cr)) {
			this.line(start, pos);

			if (this.tree) {
				stamp(this, pos);
			}

			start = nextLineStart(source, pos);
			lines?.push(start);

			if (this.stack.length === 2 && !this.tree && !cr) {
				start = skipLines(this, start);
			}
		}

		if (this.tree) {
			parseLastLine(this, start);
		} else if (start < source.length) {
			this.line(start, source.length);
		}

		this.close(1);
	}
}
