import { LINE_FEED } from '../common/chars.ts';
import { DEFINITION, HEADING, LOOSE, ROOT, SPREAD, TABLE } from '../common/kinds.ts';
import { inlineEnd, trimInline } from '../syntax/shared.ts';
import type { Anchors } from '../syntax/shared.ts';

export type Block = number & { readonly brand: 'Block' };

// `last` and `prev` are 0 for none, as neither can be the root. `end` is a position, so it's typed as
// `Block` even while 0.
export const ROOT_BLOCK: Block = 0 as Block;

// Fences are FENCE here and CODE in trees.
const KIND = 0;
const FLAGS = 1;
// The text is the source from FROM to TO, or the string at TO in `strings` if FROM is BUILT: see `appendText`.
const FROM = 2;
const TO = 3;
const INFO = 4;
const MARKER = 5;
const COUNT = 6;
const INDENT = 7;
const LINE = 8;
const END = 9;
const LAST = 10;
const PREV = 11;
const START = 12;
const STOP = 13;
const BASE = 14;
const ANCHORS = 15;
const STRIDE = 16;

// Flags, with SPREAD and LOOSE (kinds.ts), which lists and items keep in trees.
export const BLANK = 8;
export const TASK = 32;

const TRAILING_BLANK = 16;
const ENDS_BLANK = BLANK | TRAILING_BLANK;
const BUILT = -1;
const INITIAL_BLOCKS = 256;
// The most blocks whose storage `release` keeps for the next call, so one huge document isn't retained.
const SPARE_BLOCKS = 8192;
// Replaced in the constructor, so that V8 takes `fields` for a mutable field from the start. Otherwise the first `add`
// that grows it throws away all the optimized code that reads it.
const NO_FIELDS = new Int32Array(0);

// Storage of the last call's blocks, reused by the next one. A plugin calling picomark during a call finds it taken and
// allocates its own, like the call after one that threw. Fields past `size` are always 0, here too: clearing them natively
// in `release` is faster than one by one in `add`, most of all before V8 optimizes it.
let spare: Int32Array<ArrayBuffer> | undefined;

// The blocks of a document, in source order in one typed array, so that a block costs no object. Accessors that name a
// kind of block share their fields with those of other kinds.
export class BlockData {
	readonly source: string;
	size: Block = ROOT_BLOCK;
	private fields: Int32Array<ArrayBuffer> = NO_FIELDS;
	private readonly strings: string[] = [''];
	private readonly maps: Anchors[] = [{ anchors: null }];

	constructor(source: string) {
		this.source = source;
		this.fields = spare ?? new Int32Array(INITIAL_BLOCKS * STRIDE);
		spare = undefined;
		this.add(ROOT, 0, ROOT_BLOCK);
	}

	// The blocks mustn't be used afterwards.
	release(): void {
		if (this.fields.length <= SPARE_BLOCKS * STRIDE) {
			spare = this.fields.fill(0, 0, this.size);
		}
	}

	add(kind: number, start: number, parent: Block): Block {
		const block = this.size;

		if (block === this.fields.length) {
			const grown = new Int32Array(block * 2);

			grown.set(this.fields);
			this.fields = grown;
		}

		const fields = this.fields;

		this.size = this.next(block);
		fields[block + KIND] = kind;
		fields[block + START] = fields[block + STOP] = start;
		// For the root, its own parent here, both stay 0.
		fields[block + PREV] = fields[parent + LAST];
		fields[parent + LAST] = block;

		return block;
	}

	// The next block in source order: the first child, if there is one.
	next(block: Block): Block {
		return (block + STRIDE) as Block;
	}
	// The block after the last descendant, or 0 while the block is open.
	end(block: Block): Block {
		return this.fields[block + END] as Block;
	}
	close(block: Block): void {
		this.fields[block + END] = this.size;
	}
	last(block: Block): Block | 0 {
		return this.fields[block + LAST] as Block | 0;
	}
	prev(block: Block): Block | 0 {
		return this.fields[block + PREV] as Block | 0;
	}

	kind(block: Block): number {
		return this.fields[block + KIND];
	}
	flags(block: Block): number {
		return this.fields[block + FLAGS];
	}
	hasFlag(block: Block, flag: number): boolean {
		return (this.fields[block + FLAGS] & flag) !== 0;
	}
	setFlag(block: Block, flag: number, on = true): void {
		const flags = this.fields[block + FLAGS];

		this.fields[block + FLAGS] = on ? flags | flag : flags & ~flag;
	}

	carryBlank(container: Block): void {
		const last = this.last(container);

		if (last !== 0) {
			this.setFlag(container, TRAILING_BLANK, (this.fields[last + FLAGS] & ENDS_BLANK) !== 0);
		}
	}

	// remark splits CommonMark looseness: blank lines between items spread the list, blank lines between children spread the item.
	spread(list: Block): void {
		const fields = this.fields;
		const listEnd = fields[list + END];

		for (let item = list + STRIDE; item < listEnd; item = fields[item + END]) {
			const end = fields[item + END];
			const flags = fields[item + FLAGS];
			let spread = false;

			for (let child = item + STRIDE; child < end && !spread; child = fields[child + END]) {
				spread = fields[child + END] < end && (fields[child + FLAGS] & ENDS_BLANK) !== 0;
			}

			if (end < listEnd && (flags & ENDS_BLANK) !== 0) {
				fields[list + FLAGS] |= LOOSE | SPREAD;
			}

			if (spread) {
				fields[list + FLAGS] |= LOOSE;
				fields[item + FLAGS] |= SPREAD;
			}
		}
	}

	lastLine(paragraph: Block): number {
		return this.fields[paragraph + COUNT];
	}
	lastLineSource(paragraph: Block): number {
		return this.fields[paragraph + LINE];
	}
	appendParagraphLine(paragraph: Block, from: number, end: number): void {
		this.fields[paragraph + COUNT] = this.textLength(paragraph);
		this.fields[paragraph + LINE] = from;
		this.appendLine(paragraph, from, end);
	}
	// `UNCHECKED` or `CHECKED` for the first paragraph of a task, or 0.
	task(paragraph: Block): number {
		return this.fields[paragraph + MARKER];
	}
	setTask(paragraph: Block, state: number): void {
		this.fields[paragraph + MARKER] = state;
	}

	headingDepth(heading: Block): number {
		return this.fields[heading + COUNT];
	}
	setHeading(block: Block, depth: number): void {
		this.fields[block + KIND] = HEADING;
		this.fields[block + COUNT] = depth;
	}

	marker(block: Block): number {
		return this.fields[block + MARKER];
	}
	listNumber(list: Block): number {
		return this.fields[list + COUNT];
	}
	setList(list: Block, marker: number, number: number): void {
		this.fields[list + MARKER] = marker;
		this.fields[list + COUNT] = number;
	}

	itemIndent(item: Block): number {
		return this.fields[item + INDENT];
	}
	setItemIndent(item: Block, indent: number): void {
		this.fields[item + INDENT] = indent;
	}
	setDefinitions(paragraph: Block): void {
		this.fields[paragraph + KIND] = DEFINITION;
	}

	fenceLength(fence: Block): number {
		return this.fields[fence + COUNT];
	}
	fenceIndent(fence: Block): number {
		return this.fields[fence + INDENT];
	}
	info(code: Block): string {
		return this.strings[this.fields[code + INFO]];
	}
	setFence(fence: Block, marker: number, length: number, indent: number, info: string): void {
		this.fields[fence + MARKER] = marker;
		this.fields[fence + COUNT] = length;
		this.fields[fence + INDENT] = indent;
		this.fields[fence + INFO] = this.strings.push(info) - 1;
	}

	// Indented code: the length without trailing blank lines.
	codeLength(code: Block): number {
		return this.fields[code + COUNT];
	}
	setCodeLength(code: Block, length: number): void {
		this.fields[code + COUNT] = length;
	}

	htmlType(html: Block): number {
		return this.fields[html + COUNT];
	}
	setHtmlType(html: Block, type: number): void {
		this.fields[html + COUNT] = type;
	}

	aligns(table: Block): string {
		return this.strings[this.fields[table + INFO]];
	}
	setTable(block: Block, start: number, aligns: string): void {
		this.fields[block + KIND] = TABLE;
		this.fields[block + START] = start;
		this.fields[block + INFO] = this.strings.push(aligns) - 1;
	}

	// The rest up to `setAnchors` is used only with a tree. Source range; `stop` is the end of the last line with content.
	start(block: Block): number {
		return this.fields[block + START];
	}
	setStart(block: Block, start: number): void {
		this.fields[block + START] = start;
	}
	stop(block: Block): number {
		return this.fields[block + STOP];
	}
	setStop(block: Block, stop: number): void {
		this.fields[block + STOP] = stop;
	}
	// Inline text offset of the text's start before definitions, task markers or table headers were cut off.
	base(block: Block): number {
		return this.fields[block + BASE];
	}
	setBase(block: Block, base: number): void {
		this.fields[block + BASE] = base;
	}
	anchors(block: Block): Anchors {
		return this.maps[this.fields[block + ANCHORS]];
	}
	setAnchors(block: Block, anchors: Anchors): void {
		this.fields[block + ANCHORS] = this.maps.push(anchors) - 1;
	}

	text(block: Block): string {
		const from = this.fields[block + FROM];
		const to = this.fields[block + TO];

		return from === BUILT ? this.strings[to] : this.source.slice(from, to);
	}

	inlineText(block: Block): string {
		const source = this.source;
		const from = this.fields[block + FROM];
		const to = this.fields[block + TO];

		return from === BUILT ? trimInline(this.strings[to]) : source.slice(from, inlineEnd(source, from, to));
	}

	textLength(block: Block): number {
		const from = this.fields[block + FROM];
		const to = this.fields[block + TO];

		return from === BUILT ? this.strings[to].length : to - from;
	}

	// For empty text, the result means nothing.
	startsWith(block: Block, code: number): boolean {
		const from = this.fields[block + FROM];

		return (from === BUILT ? this.text(block).charCodeAt(0) : this.source.charCodeAt(from)) === code;
	}

	cutText(block: Block, start: number, end: number): void {
		const fields = this.fields;
		const from = fields[block + FROM];

		if (from === BUILT) {
			this.strings[fields[block + TO]] = this.strings[fields[block + TO]].slice(start, end);
		} else {
			fields[block + FROM] = from + start;
			fields[block + TO] = from + end;
		}
	}

	// Returns false if the text wouldn't stay one slice of the source. Always succeeds on empty text.
	extendText(block: Block, from: number, to: number): boolean {
		const fields = this.fields;

		if (fields[block + FROM] === fields[block + TO]) {
			fields[block + FROM] = from;
		} else if (fields[block + TO] !== from || fields[block + FROM] === BUILT) {
			return false;
		}

		fields[block + TO] = to;

		return true;
	}

	// Lines that follow each other in the source stay one slice of it, which avoids building and later flattening a
	// concatenated string.
	appendLine(block: Block, from: number, end: number): void {
		if (this.source.charCodeAt(end) !== LINE_FEED || !this.extendText(block, from, end + 1)) {
			this.appendText(block, this.source.slice(from, end) + '\n');
		}
	}

	appendText(block: Block, text: string): void {
		const fields = this.fields;

		if (fields[block + FROM] === BUILT) {
			this.strings[fields[block + TO]] += text;
		} else {
			fields[block + TO] = this.strings.push(this.text(block) + text) - 1;
			fields[block + FROM] = BUILT;
		}
	}
}
