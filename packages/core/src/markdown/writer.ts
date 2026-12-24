// Derived from mdast-util-to-markdown and mdast-util-gfm-table (MIT, © Titus Wormer); see LICENSE.
// Serializes a tree to Markdown like remark-stringify with remark-gfm's and remark-frontmatter's extensions. Handlers
// return strings, as there, but containers are written with a stack instead of recursion; positions aren't tracked,
// as no built-in handler needs them.
// oxlint-disable max-lines -- MarkdownWriter's handlers share its state, so they stay in one class.

import {
	ASTERISK,
	CIRCUMFLEX_ACCENT,
	GRAVE_ACCENT,
	HYPHEN_MINUS,
	LEFT_SQUARE_BRACKET,
	LESS_THAN_SIGN,
	LOW_LINE,
	SPACE,
	TILDE,
	ZERO_WIDTH_NO_BREAK_SPACE,
} from '../common/chars.ts';
import { describe } from '../common/describe.ts';
import { scanFrontmatter } from '../parse/frontmatter.ts';
import { autolink } from '../syntax/autolink.ts';
import { footnoteKey, footnoteLabel } from '../syntax/footnote.ts';
import { linkLabel, normalizeLabel } from '../syntax/link.ts';
import { HTML_TAG } from '../syntax/raw-html.ts';
import {
	backslashesBefore,
	isLineEnding,
	isSpace,
	spaces,
	MIN_FENCE_LENGTH,
	MIN_RULE_MARKERS,
	TAB_WIDTH,
} from '../syntax/shared.ts';
import { delimiterRow } from '../syntax/table.ts';
import {
	ROOT,
	QUOTE,
	LIST,
	ITEM,
	PARAGRAPH,
	HEADING,
	RULE,
	CODE,
	HTML,
	TABLE,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	STRONG,
	DELETE,
	INLINE_CODE,
	INLINE_MATH,
	MATH,
	DIRECTIVE,
	LABEL,
	LINK,
	IMAGE,
	LINK_REF,
	IMAGE_REF,
	FOOTNOTE_REF,
	BREAK,
	YAML,
	TOML,
	ORDERED,
	SPREAD,
	UNCHECKED,
	CHECKED,
	REFERENCE_TYPE,
	REFERENCE_TYPES,
	TYPES,
	attentionKind,
	containerKind,
} from '../tree/arena.ts';
import { association, indexDefinitions, textContent } from '../tree/mdast.ts';
import { encodeFirst, encodeLast, firstCharacter, lastCharacter, writeSpan } from './attention.ts';
import * as C from './escape.ts';
import { Unsafe, encodeCharacterReference } from './escape.ts';
import { normalize } from './normalize.ts';
import { markdownTable } from './table.ts';
import {
	FOOTNOTE_INDENT,
	AUTOLINK_URL,
	encodeBlankLines,
	encodeLeadingSpace,
	guardLines,
	endsAtBlankLine,
	singleHtmlBlock,
	escapeEmailAutolinks,
	escapeFootnoteLike,
	escapePipes,
	freeRun,
	hasLineEnding,
	htmlKind,
	interruptsParagraph,
	longestStreak,
	needsEnclosing,
} from './text.ts';
import type { Budget } from '../common/budget.ts';
import type { ColonLine } from '../common/syntax.ts';
import type { SyntaxOptions } from '../lite.ts';
import type { Tree } from '../tree/arena.ts';
import type { Document } from '../tree/build.ts';
import type { Settings } from './options.ts';

// CommonMark list item numbers have at most 9 digits.
const MAX_LIST_NUMBER = 999_999_999;
// Characters of a text that decide how its first one is escaped (see `peek`).
const PEEK_LENGTH = 2;
const MAX_SETEXT_DEPTH = 2;
// Splits into lines and, at odd indexes, their line endings.
const LINE_ENDING = /(\r\n?|\n)/;
// Line endings, one at a time from `lastIndex`: a native scan, faster than a loop over the characters.
const NEXT_LINE_ENDING = /\r\n?|\n/g;
const GFM_KINDS = new Set([TABLE, FOOTNOTE, DELETE, FOOTNOTE_REF]);

// A flow container being written: the child to write next and the output so far, without what its first line starts
// with (see `closeFlow`).
type FlowFrame = {
	node: number;
	child: number;
	index: number;
	result: string;
	separator: string;
	// What the lines after its first start with, with and without content, the containers around it included.
	prefix: string;
	blankPrefix: string;
	// Whether `result` ends with a line ending whose line has no prefixes yet.
	pending: boolean;
	// Its first line, once started: the thematic break check over it, and whether it's empty.
	rule: RuleCheck | undefined;
	empty: boolean;
	// What its first line starts with: a list item's bullet and the spaces after it, or a footnote definition's
	// `[^label]:`. For a list, the bullet of the list around it.
	marker: string;
	// How many `colonLines` were before it.
	colonLines: number;
};

// A run of phrasing that `phrasing` writes: the output so far, its `last` value apart, as a marker after it may encode
// its end. `before` is what comes before the next value, and `encodeFirst` the character that the next value needs
// encoded if it starts with it.
type PhrasingRun = {
	result: string;
	last: string;
	before: string;
	encodeFirst: string;
};

// A thematic break check over a line: its marker so far, or -1 when it can't be one, and how many there are.
type RuleCheck = { marker: number; count: number };

// By options, built on first use.
const UNSAFE: Unsafe[] = [];

// The `frontmatter` option accepts yaml and toml nodes, and escapes text that would read as frontmatter.
export function renderMarkdown(document: Document, settings: Settings, options?: SyntaxOptions): string {
	const markdown = new MarkdownWriter(document, settings, options).write();

	document.tree.release();

	return markdown;
}

class MarkdownWriter {
	readonly #tree: Tree;
	readonly #root: number;
	readonly #gfm: boolean;
	readonly #frontmatterNodes: boolean;
	readonly #definitions: Map<string, number>;
	readonly #footnotes: Map<string, number>;
	readonly #settings: Settings;
	readonly #unsafe: Unsafe;
	#active = 0;
	readonly #taskParagraphs = new Map<number, [paragraph: number, index: number]>();
	#bulletCurrent = '';
	#bulletLastUsed = '';
	readonly #budget: Budget;
	// The lines that could end a directive around them.
	readonly #colonLines: ColonLine[] = [];

	constructor(document: Document, settings: Settings, options?: SyntaxOptions) {
		const gfm = options?.gfm ?? true;
		const frontmatter = options?.frontmatter ?? true;

		this.#tree = document.tree;
		this.#root = document.root;
		this.#budget = document.tree.budget;

		if (document.stale) {
			indexDefinitions(document);
		}

		this.#definitions = document.definitions;
		this.#footnotes = document.footnotes;
		this.#gfm = gfm;
		this.#frontmatterNodes = frontmatter;
		this.#settings = settings;
		this.#unsafe = this.#tree.syntax
			? new Unsafe(gfm, frontmatter, this.#tree.syntax)
			: (UNSAFE[(gfm ? 1 : 0) + (frontmatter ? 2 : 0)] ??= new Unsafe(gfm, frontmatter));
	}

	write(): string {
		normalize(this.#tree, this.#root, this.#gfm);

		let result = this.#handle(this.#root, '\n', '\n');

		// Parsers drop a byte order mark, which would put what follows at the start of a line, unescaped for it.
		if (result.charCodeAt(0) === ZERO_WIDTH_NO_BREAK_SPACE) {
			result = encodeCharacterReference(ZERO_WIDTH_NO_BREAK_SPACE) + result.slice(1);
		}

		return result && !isLineEnding(result.charCodeAt(result.length - 1)) ? result + '\n' : result;
	}

	#safe(value: string, before: string, after: string, active = this.#active, encode = 0): string {
		return this.#unsafe.safe(active, value, before, after, encode);
	}

	#text(value: string, before: string, after: string): string {
		return escapeEmailAutolinks(this.#safe(value, before, after), after);
	}

	#oneLine(): boolean {
		return (this.#active & (C.HEADING_ATX | C.TABLE_CELL)) !== 0;
	}

	// Throws for nodes of options that are off, like remark-stringify without remark-gfm or remark-frontmatter, which has
	// no handler for them.
	#checkKind(kind: number): void {
		const frontmatter = kind === YAML || kind === TOML;

		if (frontmatter ? this.#frontmatterNodes : this.#gfm || !GFM_KINDS.has(kind)) {
			return;
		}

		const option = frontmatter ? 'frontmatter' : 'gfm';

		throw new Error(`picomark: can't write "${TYPES[kind]}" nodes with \`${option}: false\``);
	}

	#handle(n: number, before: string, after: string): string {
		const tree = this.#tree;
		const kind = tree.kind(n);

		switch (kind) {
			case ROOT:
			case QUOTE:
			case LIST:
			case ITEM:
			case FOOTNOTE:
			case DIRECTIVE:
				return this.#flow(n);
			case PARAGRAPH:
				return this.#paragraph(n, before, after);
			case HEADING:
				return this.#heading(n);
			case RULE:
				return this.#rule(n);
			case CODE:
				// Unlike remark-stringify, code in phrasing (from HTML such as `<td><pre>`) becomes inline code: a fence
				// would end the table or paragraph and turn the code into Markdown.
				return this.#active & C.PHRASING ? this.#inlineCode(tree.value(n)) : this.#code(n);
			case HTML:
				return this.#html(n, before, after);
			case TABLE:
				return this.#table(n);
			case DEFINITION:
				return this.#definition(n);
			case TEXT:
				return this.#text(tree.value(n), before, after);
			case INLINE_CODE:
				return this.#inlineCode(tree.value(n));
			case INLINE_MATH:
			case MATH:
				return this.#math(n, kind);
			case LINK:
			case IMAGE:
				return this.#link(n);
			case LINK_REF:
			case IMAGE_REF:
				return this.#reference(n, after);
			case FOOTNOTE_REF:
				return this.#footnoteReference(n, before, after);
			case BREAK:
				return this.#hardBreak(before);
			case YAML:
			case TOML:
				return this.#frontmatter(n, kind);
			default:
				// Emphasis, strong and delete are written by `phrasing`, which `normalize` puts all of them in.
				throw new Error(
					`picomark: internal error, the Markdown writer can't handle a ${describe(TYPES[kind] ?? kind)} node here.`,
				);
		}
	}

	#frontmatter(n: number, kind: number): string {
		const value = frontmatterBlock(kind, this.#tree.value(n));
		const first = n === this.#tree.first(this.#root);

		// Its value would read back as Markdown.
		if (!first || scanFrontmatter(value)?.end !== value.length) {
			const problem = first ? 'its value contains a closing fence line' : "it isn't the first node";

			throw new Error(`picomark: can't write this "${TYPES[kind]}" node, as ${problem}`);
		}

		return value;
	}

	#rule(n: number): string {
		// Unlike remark-stringify, `---` can't start the document, as it would open frontmatter.
		return this.#settings.rule === '-' && n === this.#tree.first(this.#root)
			? '***'
			: this.#settings.rule.repeat(3);
	}

	#html(n: number, before: string, after: string): string {
		const tree = this.#tree;
		const value = tree.value(n);

		if (this.#active & C.PHRASING) {
			const lines = this.#htmlLines(value);

			// Blank HTML, which only plugins can make, could end the paragraph with a blank line, so it's escaped as text.
			if (/^[ \t]*$/.test(lines)) {
				return this.#text(lines, before, after);
			}

			return this.#active & C.TABLE_CELL ? escapePipes(lines) : lines;
		}

		// Unlike remark-stringify, which keeps up to 3 spaces before flow HTML: they could move it into a list before it,
		// or make code in an item whose content is indented further than it needs to be.
		return value.replace(/^[ \t]+/, '');
	}

	// The label of reference `n`, or '' when it reads back without its `definition`.
	#referenceLabel(n: number, definition: number | undefined): string {
		return definition && this.#label(definition) ? this.#label(n) : '';
	}

	#footnoteReference(n: number, before: string, after: string): string {
		const label = this.#referenceLabel(n, this.#footnotes.get(footnoteKey(this.#tree.label(n)!)));

		// Without a definition, the reference comes back as text, so it's escaped as text: remark-stringify writes
		// `[^<b>]` as is, which comes back as HTML.
		return label ? '[^' + label + ']' : this.#text('[^' + association(this.#tree, n) + ']', before, after);
	}

	#hardBreak(before: string): string {
		if (!this.#oneLine()) {
			return '\\\n';
		}

		// Unlike remark-stringify, which writes a space. HTML is the only line break that a cell can hold.
		if (this.#active & C.TABLE_CELL) {
			return '<br>';
		}

		return before.includes(' ') || before.includes('\t') ? '' : ' ';
	}

	// The first character that `n`, which isn't a span, serializes to, for what is written before it.
	#peek(n: number): string {
		switch (this.#tree.kind(n)) {
			case HTML: {
				// Unlike remark-stringify, the actual first character: text before ` <div>` that reads as a list item
				// with it would put the HTML at the start of the item's line.
				const value = this.#tree.value(n);

				return value && value.charCodeAt(0) !== LESS_THAN_SIGN ? firstInCell(value) : '<';
			}
			case INLINE_CODE:
			case CODE:
				return '`';
			case LINK:
				return this.#autolink(n) ? '<' : '[';
			case IMAGE:
			case IMAGE_REF:
				return '!';
			case LINK_REF:
			case FOOTNOTE_REF:
				return '[';
			case TEXT: {
				// Whether `safe` escapes the first character depends on the next one at most, so a prefix saves
				// escaping the whole text twice. A `<` may still get a backslash from `escapeEmailAutolinks`, which
				// looks further.
				const head = this.#safe(this.#tree.value(n).slice(0, PEEK_LENGTH), '', '');

				if (head.charCodeAt(0) !== LESS_THAN_SIGN) {
					return firstInCell(head);
				}

				return firstCharacter(this.#handle(n, '', ''));
			}
			default:
				return firstCharacter(this.#handle(n, '', ''));
		}
	}

	// Writes root, block quote, list, list item or footnote definition `n`, with a stack for the ones inside it instead
	// of recursion, as their nesting is only bounded by the input. Each line gets the prefixes of all the containers
	// around it when it's written, so a finished container is never indented again.
	#flow(n: number): string {
		const tree = this.#tree;
		const stack = [this.#openFlow(n, undefined)];

		for (;;) {
			const frame = stack[stack.length - 1];
			const child = frame.child;

			if (child) {
				frame.index++;

				const kind = tree.kind(child);

				this.#checkKind(kind);

				if (containerKind(kind)) {
					stack.push(this.#openFlow(child, frame));
					continue;
				}

				const value = this.#handle(child, '\n', '\n');

				// `normalize` drops empty leaves and strips blank HTML lines at the edges, so only containers without
				// children start with an empty first line.
				if (!frame.rule) {
					frame.rule = { marker: 0, count: 0 };
					frame.empty = !value || isLineEnding(value.charCodeAt(0));
					addRule(frame.rule, value);
				}

				this.#append(frame, frame.separator + value);
				tree.syntax?.[DIRECTIVE]?.addColonLines(this.#colonLines, value, frame.prefix.length);
			} else {
				stack.pop();

				const value = this.#closeFlow(frame);

				if (!stack.length) {
					return value;
				}

				this.#appendFlow(stack[stack.length - 1], frame, value);
			}

			const outer = stack[stack.length - 1];
			const written = outer.child;

			if (tree.kind(written) !== LIST) {
				this.#bulletLastUsed = '';
			}

			const next = tree.next(written);

			outer.separator = next ? this.#between(written, next, outer.node, outer.index - 1) : '';
			outer.child = next;
		}
	}

	#openFlow(n: number, outer: FlowFrame | undefined): FlowFrame {
		const tree = this.#tree;
		const prefix = outer ? outer.prefix : '';
		const frame: FlowFrame = {
			node: n,
			child: tree.first(n),
			index: 0,
			result: '',
			separator: '',
			prefix,
			blankPrefix: outer ? outer.blankPrefix : '',
			pending: false,
			rule: undefined,
			empty: true,
			marker: '',
			colonLines: this.#colonLines.length,
		};

		switch (tree.kind(n)) {
			case QUOTE:
				frame.prefix = prefix + '> ';
				frame.blankPrefix = prefix + '>';
				break;
			case LIST:
				frame.marker = this.#bulletCurrent;
				this.#bulletCurrent = this.#listBullet(n);
				break;
			case ITEM:
				frame.marker = this.#itemMarker(n, outer ? outer.index - 1 : 0);
				frame.prefix = prefix + ' '.repeat(frame.marker.length);
				break;
			case FOOTNOTE:
				frame.marker = '[^' + this.#label(n) + ']:';

				// Only plugins can make these, which would read back as text.
				if (frame.marker === '[^]:') {
					throw new Error("picomark: can't write a footnote label that is empty, too long or has spaces");
				}

				frame.prefix = prefix + FOOTNOTE_INDENT;
				break;
			case DIRECTIVE: {
				const label = frame.child;
				let content: string | null = null;

				if (tree.kind(label) === PARAGRAPH && tree.flags(label) === LABEL) {
					content = this.#phrasingIn(C.HEADING_ATX | C.DIRECTIVE_LABEL, label, '[', '\n');
					frame.child = tree.next(label);
				}

				frame.marker = tree.syntax![DIRECTIVE]!.markdown(tree.value(n), content);
				break;
			}
		}

		return frame;
	}

	// Finishes writing flow container `frame.node`: its output, with what its first line starts with. Its first line
	// state becomes the one of that output.
	#closeFlow(frame: FlowFrame): string {
		const tree = this.#tree;
		const n = frame.node;
		const rule = (frame.rule ??= { marker: 0, count: 0 });
		let head = '';

		switch (tree.kind(n)) {
			case QUOTE:
				head = frame.empty ? '>' : '> ';
				rule.marker = -1;
				this.#resolve(frame, true);
				// They start with `>`, so they can't end a container around it.
				this.#colonLines.length = frame.colonLines;
				break;
			case LIST:
				this.#bulletLastUsed = this.#bulletCurrent;
				this.#bulletCurrent = frame.marker;
				break;
			case ITEM:
				head = itemHead(frame.marker, frame.empty, rule);

				// The content of an item that starts it on the next line has its prefix there.
				if (head.endsWith('\n')) {
					head += frame.prefix;
				}

				break;
			case FOOTNOTE:
				if (!tree.first(n)) {
					head = frame.marker;
				} else if (this.#settings.firstLineBlank) {
					// An empty first line comes only from a container without children (see `flow`).
					head = frame.marker + '\n' + (frame.empty ? frame.blankPrefix : frame.prefix);
				} else {
					head = frame.marker + ' ';
				}

				rule.marker = -1;
				break;
			case DIRECTIVE: {
				const column = frame.prefix.length;
				// Longer than any line that would end it, so it stands in for those lines in the containers around it.
				const fence = tree.syntax![DIRECTIVE]!.fence(this.#colonLines.splice(frame.colonLines), column);

				this.#colonLines.push([column, fence.length]);

				head = fence + frame.marker + '\n' + frame.prefix;
				this.#append(frame, (frame.result && '\n') + fence);
				rule.marker = -1;
				break;
			}
		}

		frame.empty &&= !head;

		return head + frame.result;
	}

	#appendFlow(outer: FlowFrame, frame: FlowFrame, value: string): void {
		// Its first line continues the line of `outer`, which takes it as it is.
		if (!outer.rule) {
			outer.rule = frame.rule;
			outer.empty = frame.empty;
		}

		this.#append(outer, outer.separator);
		this.#resolve(outer, false);
		outer.result += value;
		this.#budget.fit(outer.result.length);
		// The blank prefix of every container but a quote is the one of the container around it, and `closeFlow`
		// writes a quote's itself.
		outer.pending = frame.pending;
	}

	// Adds `text` to the output of `frame`, with the prefixes of the lines it starts. A started line gets them when its
	// first character comes, or the ones for a blank line when it ends empty.
	#append(frame: FlowFrame, text: string): void {
		if (!text) {
			return;
		}

		if (!frame.prefix) {
			frame.result += text;

			return;
		}

		let start = 0;

		NEXT_LINE_ENDING.lastIndex = 0;

		for (let match = NEXT_LINE_ENDING.exec(text); match; match = NEXT_LINE_ENDING.exec(text)) {
			const next = NEXT_LINE_ENDING.lastIndex;

			this.#resolve(frame, match.index === start);
			frame.result += text.slice(start, next);
			frame.pending = true;
			start = next;
		}

		if (start < text.length) {
			this.#resolve(frame, false);
			frame.result += text.slice(start);
		}
	}

	#resolve(frame: FlowFrame, blank: boolean): void {
		if (frame.pending) {
			frame.result += blank ? frame.blankPrefix : frame.prefix;
			frame.pending = false;
			this.#budget.fit(frame.result.length);
		}
	}

	// HTML in phrasing as it's written. Unlike remark-stringify, a line ending in it becomes a space when the line after
	// it would end the paragraph or start a block, and turn the rest of an inline comment into live markup. Only
	// whitespace inside the HTML changes then, but in an attribute value that can change the value: browsers drop line
	// endings from a URL but keep spaces. ATX headings and table cells can't hold line endings at all.
	#htmlLines(value: string): string {
		// HTML from a parser starts with `<` and ends with `>`, unless a syntax plugin takes in the rest of an unfinished
		// element. That and other values, which plugins can make, go on one line, as their first or last line could start a
		// block together with what is written around it.
		return this.#lines(value, value.charCodeAt(0) === LESS_THAN_SIGN && value.endsWith('>'));
	}

	// `value` with its line endings, or without if it can't `keep` any.
	#lines(value: string, keep: boolean): string {
		if (!hasLineEnding(value)) {
			return value;
		}

		if (!keep || this.#oneLine()) {
			return spaces(value);
		}

		const parts = value.split(LINE_ENDING);
		let result = parts[0];

		for (let i = 1; i < parts.length; i += 2) {
			result += (interruptsParagraph(parts[i + 1], this.#gfm, this.#tree.syntax) ? ' ' : parts[i]) + parts[i + 1];
		}

		return result;
	}

	// The line endings between flow siblings `left` and `right`: the join rules of mdast-util-to-markdown and its GFM
	// extensions, with picomark's own. `index` is the index of `left` in `parent`.
	#between(left: number, right: number, parent: number, index: number): string {
		const tree = this.#tree;
		const leftKind = tree.kind(left);
		const rightKind = tree.kind(right);

		// Unlike remark-stringify, a table neither continues a block on the next line nor is continued by one: a table
		// after a list or block quote would continue its last paragraph and move into that container. A table can
		// interrupt a paragraph, so a tight item stays tight, unless its header row would read as a delimiter row, which
		// would make the paragraph's last line the header.
		if (leftKind === TABLE || (rightKind === TABLE && (leftKind !== PARAGRAPH || this.#delimiterHeader(right)))) {
			return '\n\n';
		}

		// `tightDefinitions`: no blank line between definitions. Definitions before a task item's paragraph stay tight,
		// so the paragraph keeps its checkbox.
		if (
			leftKind === DEFINITION &&
			((this.#settings.tightDefinitions && rightKind === DEFINITION) || this.#beforeTaskParagraph(parent, index))
		) {
			return '\n';
		}

		const parentKind = tree.kind(parent);

		if ((parentKind !== LIST && parentKind !== ITEM) || tree.flags(parent) & SPREAD) {
			return '\n\n';
		}

		return this.#tightBetween(left, right);
	}

	// Whether the header row of `table` would read as a delimiter row. Padding it to one cell per `align` entry, or else
	// to the widest row, adds empty cells, which a delimiter row can't have.
	#delimiterHeader(table: number): boolean {
		const tree = this.#tree;
		const cells = this.#rowCells(tree.first(table));
		const header = '|' + cells.join('|') + '|';
		let widest = 0;

		for (let row = tree.first(table); row; row = tree.next(row)) {
			let size = 0;

			for (let cell = tree.first(row); cell; cell = tree.next(cell)) {
				size++;
			}

			widest = Math.max(widest, size);
		}

		return cells.length >= (tree.value(table).length || widest) && delimiterRow(header, 0, header.length) !== '';
	}

	#beforeTaskParagraph(parent: number, index: number): boolean {
		return this.#gfm && this.#tree.kind(parent) === ITEM && index < this.#taskParagraph(parent)[1];
	}

	// The line endings between blocks in a tight list or list item: one, unless the blocks would then merge.
	#tightBetween(left: number, right: number): string {
		const tree = this.#tree;
		const leftKind = tree.kind(left);
		const rightKind = tree.kind(right);

		if ((leftKind === DEFINITION || leftKind === PARAGRAPH) && !canInterrupt(tree, right)) {
			// A block quote's first line of only `>` ends the paragraph without making the item loose.
			return rightKind === QUOTE ? '\n>\n' : '\n\n';
		}

		if (
			(leftKind === QUOTE && rightKind === QUOTE) ||
			(leftKind === PARAGRAPH && rightKind === RULE && this.#settings.rule === '-')
		) {
			return '\n\n';
		}

		const tail = lastBlock(tree, left);
		const tailKind = tree.kind(tail);

		// A table without rows reads back as a paragraph.
		if (
			tailKind !== DEFINITION &&
			tailKind !== PARAGRAPH &&
			tailKind !== HTML &&
			(tailKind !== TABLE || tree.first(tail))
		) {
			return '\n';
		}

		if (!this.#continuesTail(tail, right, leftKind)) {
			return this.#readsAsTitle(left, right) ? '\n\\' : '\n';
		}

		// After a block quote, a line of only `>` ends its last block without the blank line that would make the item
		// loose, as in `- > a\n  >\n  b`.
		return leftKind === QUOTE ? '\n>\n' : '\n\n';
	}

	// Whether `right` on the next line would continue or change paragraph, definition or HTML `tail`, the end of a block of
	// kind `leftKind`.
	#continuesTail(tail: number, right: number, leftKind: number): boolean {
		const tree = this.#tree;
		const rightKind = tree.kind(right);

		// The end of a container ends an HTML block, but not HTML from plugins that is or ends in a paragraph
		// (`<span>x</span>`).
		if (tree.kind(tail) === HTML) {
			const value = tree.value(tail);

			return !singleHtmlBlock(value, tree.syntax) || (leftKind === HTML && endsAtBlankLine(value));
		}

		if (rightKind === HTML) {
			const kind = htmlKind(tree.value(right));

			return kind === 0 || kind === HTML_TAG;
		}

		// After a definition (then `left` is `tail`), any block can follow on the next line. A start that would read as
		// its missing title gets a backslash (`readsAsTitle`).
		return (
			leftKind !== DEFINITION &&
			(rightKind === PARAGRAPH ||
				rightKind === DEFINITION ||
				(rightKind === HEADING && this.#headingAsSetext(right)))
		);
	}

	// Whether paragraph or setext heading `right` starts with what would read as the title that definition `left` lacks.
	#readsAsTitle(left: number, right: number): boolean {
		const tree = this.#tree;
		const rightKind = tree.kind(right);
		const first = tree.first(right);

		return (
			tree.kind(left) === DEFINITION &&
			!tree.extra(left) &&
			(rightKind === PARAGRAPH || (rightKind === HEADING && this.#headingAsSetext(right))) &&
			!attentionKind(tree.kind(first)) &&
			/^["'(]/.test(this.#peek(first))
		);
	}

	// The paragraph of a task item that gets the checkbox and its index: its first, after definitions only. Cached,
	// as every join between those definitions asks.
	#taskParagraph(item: number): [paragraph: number, index: number] {
		const tree = this.#tree;
		let result = this.#taskParagraphs.get(item);

		if (result) {
			return result;
		}

		result = [0, -1];

		if (tree.flags(item) & (CHECKED | UNCHECKED)) {
			let index = 0;

			for (let child = tree.first(item); child; child = tree.next(child), index++) {
				if (tree.kind(child) === PARAGRAPH) {
					result = [child, index];
				}

				if (tree.kind(child) !== DEFINITION) {
					break;
				}
			}
		}

		this.#taskParagraphs.set(item, result);

		return result;
	}

	#phrasingIn(construct: number, n: number, before: string, after: string): string {
		const outer = this.#active;

		this.#active |= construct | C.PHRASING;

		const value = this.#phrasing(n, before, after, '');

		this.#active = outer;

		return value;
	}

	// The children of `parent` as phrasing. `outer` is the marker when `parent` is a span. `normalize` leaves no span or
	// link in one of its kind, so this recurses four levels at most.
	#phrasing(parent: number, before: string, after: string, outer: string): string {
		const tree = this.#tree;
		const run: PhrasingRun = { result: '', last: '', before, encodeFirst: '' };
		let nextMarker = this.#marker(tree.first(parent), outer, outer);

		for (let node = tree.first(parent); node; node = tree.next(node)) {
			const marker = nextMarker;
			const next = tree.next(node);
			const kind = tree.kind(node);

			this.#checkKind(kind);
			nextMarker = this.#marker(next, marker, outer);

			const following = next ? nextMarker || this.#peek(next) : after;

			if (marker) {
				this.#span(run, node, marker, following);
			} else {
				this.#phrase(run, node, following);
			}
		}

		return run.result + run.last;
	}

	// The marker of span `n` after marker `previous` (or ''), in a span with marker `outer`; '' for other nodes. A marker
	// next to another one takes the other character, so that they don't read as one run, unless strong is all of an
	// emphasis (`***a***`). As spans of one kind don't touch or nest, that always reads back.
	#marker(n: number, previous: string, outer: string): string {
		const tree = this.#tree;
		const kind = tree.kind(n);

		if (!attentionKind(kind)) {
			return '';
		}

		if (kind === DELETE) {
			return '~~';
		}

		const strong = kind === STRONG;
		const preferred = strong ? this.#settings.strong : this.#settings.emphasis;
		const last = !tree.next(n);
		const taken = previous.startsWith(preferred) || (last && outer.startsWith(preferred));
		const all = strong && last && !tree.prev(n) && outer.length === 1;
		const other = preferred === '*' ? '_' : '*';

		return (taken && !all ? other : preferred).repeat(strong ? 2 : 1);
	}

	#span(run: PhrasingRun, n: number, marker: string, after: string): void {
		const inner = this.#phrasing(n, marker, marker, marker);
		const [value, encodeBefore, encodeAfter] = writeSpan(inner, marker, run.before, after, this.#tree.syntax);

		run.result +=
			encodeBefore && run.last && !isLineEnding(run.before.charCodeAt(0)) ? encodeLast(run.last) : run.last;
		run.last = value;
		run.before = marker.charAt(0);
		run.encodeFirst = encodeAfter ? firstCharacter(after) : '';
	}

	#phrase(run: PhrasingRun, node: number, after: string): void {
		let value = this.#handle(node, run.before, after);

		if (!value) {
			return;
		}

		// Unlike remark-stringify, a `:` after a reference at the start of a line is escaped, as they'd form a definition.
		if (
			after === ':' &&
			isLineEnding(run.before.charCodeAt(0)) &&
			value.startsWith('[') &&
			Math.max(linkLabel(value, 0), footnoteLabel(value, 0)) === value.length
		) {
			value += '\\';
		}

		if (run.encodeFirst === firstCharacter(value)) {
			value = encodeFirst(value);
		}

		run.encodeFirst = '';
		run.result += run.last;
		run.last = value;
		run.before = lastCharacter(value);
	}

	#paragraph(n: number, before: string, after: string): string {
		const tree = this.#tree;
		const parent = tree.parent(n);
		let checkbox = '';

		if (this.#gfm && tree.kind(parent) === ITEM && this.#taskParagraph(parent)[0] === n) {
			checkbox = tree.flags(parent) & CHECKED ? '[x] ' : '[ ] ';
		}

		// An empty task paragraph serializes as a paragraph of one space.
		if (checkbox && !tree.first(n)) {
			return checkbox + this.#safe(' ', before, after, this.#active | C.PHRASING);
		}

		// Unlike remark-stringify, no line can start another block, which would turn text into HTML, and whitespace at the
		// start of HTML from plugins is encoded: it would widen a list item's content, so the blocks after it would leave
		// the item, or make indented code.
		return guardLines(checkbox + this.#phrasingIn(C.PHRASING, n, before, after), this.#gfm);
	}

	#heading(n: number): string {
		const tree = this.#tree;
		const rank = tree.flags(n);

		if (this.#headingAsSetext(n)) {
			const value = guardLines(this.#phrasingIn(C.PHRASING, n, '\n', '\n'), this.#gfm);
			const lineStart = Math.max(value.lastIndexOf('\r'), value.lastIndexOf('\n')) + 1;

			return value + '\n' + (rank === 1 ? '=' : '-').repeat(value.length - lineStart);
		}

		const sequence = '#'.repeat(rank);
		const content = encodeLeadingSpace(this.#phrasingIn(C.HEADING_ATX, n, '# ', '\n'));
		const value = content ? sequence + ' ' + content : sequence;

		return this.#settings.closeAtx ? value + ' ' + sequence : value;
	}

	#headingAsSetext(n: number): boolean {
		const tree = this.#tree;

		if (tree.flags(n) > MAX_SETEXT_DEPTH || !textContent(tree, n)) {
			return false;
		}

		if (this.#settings.setext && !this.#setextLoosens(n)) {
			return true;
		}

		// A heading with a line ending in its content can only be setext. Image alt doesn't count.
		let child = tree.first(n);

		while (child) {
			const kind = tree.kind(child);

			if (kind === BREAK) {
				return true;
			}

			// Unlike remark, only line endings that are written count: code goes on one line, and HTML may too.
			if (
				(kind === TEXT && hasLineEnding(tree.value(child))) ||
				(kind === HTML && hasLineEnding(this.#htmlLines(tree.value(child))))
			) {
				return true;
			}

			child = tree.following(child, n, kind !== IMAGE && kind !== IMAGE_REF);
		}

		return false;
	}

	// Whether heading `n` in a tight item would need a blank line before it as setext, which makes the item loose, and
	// not as ATX: after a paragraph, or a definition at the end of a container, which reads as part of a paragraph there.
	// A block quote ends its last block with `>`.
	#setextLoosens(n: number): boolean {
		const tree = this.#tree;
		const parent = tree.parent(n);
		const prev = tree.prev(n);

		if (!prev || tree.kind(parent) !== ITEM || tree.flags(parent) & SPREAD || tree.kind(prev) === QUOTE) {
			return false;
		}

		const tail = lastBlock(tree, prev);
		const tailKind = tree.kind(tail);

		return tailKind === PARAGRAPH || (tailKind === DEFINITION && prev !== tail);
	}

	#code(n: number): string {
		const tree = this.#tree;
		const marker = this.#settings.fence;
		const raw = tree.value(n);

		const sequence = marker.repeat(Math.max(longestStreak(raw, marker) + 1, MIN_FENCE_LENGTH));
		const grave = marker === '`';
		const lang = tree.extra(n);
		const meta = tree.label(n);
		let info = '';

		if (lang) {
			info = this.#safe(lang, marker, ' ', this.#active | (grave ? C.LANG_GRAVE : C.LANG_TILDE), GRAVE_ACCENT);

			// Unlike remark-stringify, a leading `~` of the info string after a tilde fence is encoded, as it would
			// lengthen the fence.
			if (!grave && info.charCodeAt(0) === TILDE) {
				info = encodeCharacterReference(TILDE) + info.slice(1);
			}
		}

		if (lang && meta) {
			const active = this.#active | (grave ? C.META_GRAVE : C.META_TILDE);

			info += ' ' + this.#safe(meta, ' ', '\n', active, GRAVE_ACCENT);
		}

		return sequence + info + '\n' + (raw && raw + '\n') + sequence;
	}

	// The bullet of list `n`, inside its `list` construct. A list right after another one takes the other bullet, which
	// keeps the two apart.
	#listBullet(n: number): string {
		const settings = this.#settings;

		if (this.#tree.flags(n) & ORDERED) {
			const bullet = settings.bulletOrdered;

			if (bullet !== this.#bulletLastUsed) {
				return bullet;
			}

			return bullet === '.' ? ')' : '.';
		}

		const bullet = settings.bullet;

		return bullet === this.#bulletLastUsed || this.#bulletReadsAsRule(n, bullet) ? settings.bulletOther : bullet;
	}

	#bulletReadsAsRule(n: number, bullet: string): boolean {
		const tree = this.#tree;
		const first = tree.first(n);

		if (!first) {
			return false;
		}

		const parentItem = tree.parent(n);
		const list = tree.parent(parentItem);

		// An empty first item directly in the first item of a first item would read as a thematic break.
		if (
			(bullet === '*' || bullet === '-') &&
			!tree.first(first) &&
			!tree.prev(n) &&
			tree.kind(parentItem) === ITEM &&
			!tree.prev(parentItem) &&
			tree.kind(list) === LIST &&
			!tree.prev(list) &&
			tree.kind(tree.parent(list)) === ITEM
		) {
			return true;
		}

		if (this.#settings.rule !== bullet) {
			return false;
		}

		for (let item = first; item; item = tree.next(item)) {
			if (tree.kind(tree.first(item)) === RULE) {
				return true;
			}
		}

		return false;
	}

	// The bullet of list item `n`, the child of its list at `index`, and the spaces after it, up to its content.
	#itemMarker(n: number, index: number): string {
		const tree = this.#tree;
		const parent = tree.parent(n);
		const settings = this.#settings;
		let bullet = this.#bulletCurrent || settings.bullet;

		if (tree.kind(parent) === LIST && tree.flags(parent) & ORDERED) {
			const start = tree.number(parent);
			const offset = settings.incrementListMarker ? index : 0;

			// Past the largest number, items repeat it, which keeps them in the list. remark-stringify writes a number
			// that turns the item into text.
			bullet = Math.min((start > -1 ? start : 1) + offset, MAX_LIST_NUMBER) + bullet;
		}

		let size = bullet.length + 1;

		if (
			settings.listItemIndent === 'tab' ||
			(settings.listItemIndent === 'mixed' &&
				((tree.kind(parent) === LIST && tree.flags(parent) & SPREAD) || tree.flags(n) & SPREAD))
		) {
			size = Math.ceil(size / TAB_WIDTH) * TAB_WIDTH;
		}

		return bullet.padEnd(size);
	}

	#inlineCode(value: string): string {
		// Unlike remark-stringify, code spans go on one line, as they read line endings as spaces: a line ending could
		// end the paragraph, heading or table row, or start a block, and leave the code as Markdown.
		let code = spaces(value);
		const sequence = '`'.repeat(freeRun(code, '`'));
		const content = /[^ ]/.test(code);
		const head = code.charCodeAt(0);
		const tail = code.charCodeAt(code.length - 1);

		if (content && ((head === SPACE && tail === SPACE) || head === GRAVE_ACCENT || tail === GRAVE_ACCENT)) {
			code = ' ' + code + ' ';
		}

		code = sequence + code + sequence;

		return this.#active & C.TABLE_CELL ? escapePipes(code) : code;
	}

	#math(n: number, kind: typeof INLINE_MATH | typeof MATH): string {
		const syntax = this.#tree.syntax!;
		const value = this.#tree.value(n);

		if (!(this.#active & C.PHRASING)) {
			return syntax[kind]!.markdown(value, this.#tree.label(n));
		}

		const math = syntax[INLINE_MATH]!.markdown(value, null);
		// With a line ending after it, `$$` would start a block at the start of a line.
		const lines = this.#lines(math, !math.startsWith('$$'));

		return this.#active & C.TABLE_CELL ? escapePipes(lines) : lines;
	}

	#autolink(n: number): boolean {
		const tree = this.#tree;
		const url = tree.value(n);
		const child = tree.first(n);

		if (
			this.#settings.resourceLink ||
			!url ||
			tree.extra(n) ||
			!child ||
			tree.next(child) ||
			tree.kind(child) !== TEXT
		) {
			return false;
		}

		// Unlike remark-stringify, a `|` in a table cell makes it a resource link, as an autolink can't hold the `\|`
		// it needs there: `%7C` would change the text, and remark keeps the backslash of `<…\|>` in the URL.
		if (url.includes('|') && this.#active & C.TABLE_CELL) {
			return false;
		}

		const raw = textContent(tree, n);
		// Unlike remark-stringify, `mailto:` is dropped only when the rest parses back as an email autolink, so
		// `[script](mailto:script)` doesn't turn into `<script>`.
		const email = 'mailto:' + raw === url && autolink('<' + raw + '>', 0) === -(raw.length + 2);

		return (raw === url || email) && AUTOLINK_URL.test(url);
	}

	#link(n: number): string {
		const tree = this.#tree;
		const image = tree.kind(n) === IMAGE;

		// `autolink` leaves out text that would need escapes there.
		if (!image && this.#autolink(n)) {
			return '<' + textContent(tree, n) + '>';
		}

		const value = (image ? '![' : '[') + this.#labelText(n, image) + '](';

		return value + this.#resource(tree.value(n), tree.extra(n) || undefined, ')', this.#active | C.RESOURCE) + ')';
	}

	#labelText(n: number, image: boolean): string {
		return escapeFootnoteLike(
			image
				? escapeEmailAutolinks(this.#safe(textContent(this.#tree, n), '[', ']', this.#active | C.LABEL), ']')
				: this.#phrasingIn(C.LABEL, n, '[', ']'),
		);
	}

	// A destination, then a title unless it's undefined, before `end`: a `)`, or the line ending after a definition.
	#resource(url: string, title: string | undefined, end: string, active: number): string {
		const enclose = url ? needsEnclosing(url) : title !== undefined || end === '\n';
		const destination = enclose
			? '<' + this.#safe(url, '<', '>', active | C.DESTINATION_LITERAL) + '>'
			: this.#safe(url, '(', title === undefined ? end : ' ', active | C.DESTINATION_RAW);

		if (title === undefined) {
			return destination;
		}

		const quote = this.#settings.quote;

		// Unlike remark-stringify, a title can't hold a blank line, which would leave the link or definition as text and
		// its title as Markdown: the line ending before it is written as a character reference. A CRLF whose CR is encoded
		// is encoded whole.
		const escaped = this.#safe(
			title,
			quote,
			quote,
			active | (quote === '"' ? C.TITLE_QUOTE : C.TITLE_APOSTROPHE),
		).replaceAll('&#xD;\n', '&#xD;&#xA;');

		return destination + ' ' + quote + encodeBlankLines(escaped) + quote;
	}

	// Unlike remark-stringify, the label of reference or definition `n` as it was read, on one line, so it pairs as it did,
	// or '' if it can't be read again, as some from plugins. Inserted nodes pair by `identifier`, so their `label` is
	// written only if it matches that.
	#label(n: number): string {
		const tree = this.#tree;
		const footnote = tree.kind(n) === FOOTNOTE || tree.kind(n) === FOOTNOTE_REF;
		const given = tree.insertedLabels?.get(n);
		const identifier = tree.label(n)!;
		let label = spaces(given && normalizeLabel(given) === normalizeLabel(identifier) ? given : identifier);

		// `[^a]: /u` is a footnote definition in GFM. Matching ignores the space.
		if (!footnote && label.charCodeAt(0) === CIRCUMFLEX_ACCENT) {
			label = ' ' + label;
		}

		const text = (footnote ? '[^' : '[') + label + ']';

		if ((footnote ? footnoteLabel(text, 0) : linkLabel(text, 0)) !== text.length || !normalizeLabel(label)) {
			return '';
		}

		if (!(this.#active & C.TABLE_CELL)) {
			return label;
		}

		// A cell reads `\|` as `|`, so it can't hold a label with a `\|`.
		const escaped = escapePipes(label);

		return escaped.replaceAll('\\|', '|') === label ? escaped : '';
	}

	#reference(n: number, after: string): string {
		const tree = this.#tree;
		const image = tree.kind(n) === IMAGE_REF;
		const type = REFERENCE_TYPES[tree.flags(n) & REFERENCE_TYPE];
		const reference = this.#referenceLabel(n, this.#definitions.get(normalizeLabel(tree.label(n)!)));

		// Unlike remark-stringify, a reference without a definition, which plugins can make, is escaped as text: it
		// reads back as text anyway, and its brackets could pair with the ones around it. Its text and label are
		// written as text too, as they aren't in a label: a `www.` in them would link.
		if (!reference) {
			const open = image ? '!\\[' : '\\[';
			// In the text of a link, a `]` would end it.
			const close = this.#active & C.LABEL ? '\\]' : ']';
			const text = image
				? this.#text(textContent(tree, n), open, close)
				: this.#phrasingIn(C.PHRASING, n, open, close);
			let label = '';

			if (type === 'full' || !text) {
				label = '\\[' + this.#text(association(tree, n), '\\[', close) + close;
			} else if (type === 'collapsed') {
				label = '\\[' + close;
			}

			return open + text + close + label;
		}

		const text = this.#labelText(n, image);
		const value = (image ? '![' : '[') + text + '][';

		if (type === 'full' || !text || spaces(text) !== reference) {
			return value + reference + ']';
		}

		// Unlike remark-stringify, a shortcut reference before a `[` is collapsed, as the bracket would read as its label.
		return type === 'shortcut' && after.charCodeAt(0) !== LEFT_SQUARE_BRACKET ? value.slice(0, -1) : value + ']';
	}

	#definition(n: number): string {
		const tree = this.#tree;
		const label = this.#label(n);

		// It would read back as text, its label and title as Markdown.
		if (!label) {
			return '<!---->';
		}

		return '[' + label + ']: ' + this.#resource(tree.value(n), tree.extra(n) || undefined, '\n', this.#active);
	}

	#table(n: number): string {
		const tree = this.#tree;

		const matrix: string[][] = [];

		for (let row = tree.first(n); row; row = tree.next(row)) {
			matrix.push(this.#rowCells(row));
		}

		return markdownTable(matrix, tree.value(n), this.#settings, this.#budget);
	}

	#rowCells(row: number): string[] {
		const tree = this.#tree;
		const cells: string[] = [];

		for (let cell = tree.first(row); cell; cell = tree.next(cell)) {
			cells.push(this.#tableCell(cell));
		}

		return cells;
	}

	#tableCell(n: number): string {
		const around = this.#settings.tableCellPadding ? ' ' : '|';

		const value = encodeLeadingSpace(this.#phrasingIn(C.TABLE_CELL, n, around, around));

		// Without padding, a backslash at the end, which only raw HTML can have, would escape the `|` after the cell.
		if (this.#settings.tableCellPadding === false && backslashesBefore(value, value.length) % 2) {
			return value + ' ';
		}

		// A cell's content is trimmed when read, so spaces and tabs at its edges, which only character references
		// make, are encoded too.
		return isSpace(value.charCodeAt(value.length - 1)) ? encodeLast(value) : value;
	}
}

// The head of a list item with `marker`, before a first line that's `empty` or holds what `rule` has checked.
function itemHead(marker: string, empty: boolean, rule: RuleCheck): string {
	const bullet = marker.trimEnd();

	addRule(rule, bullet);

	// Unlike remark-stringify, an item whose first line, bullet included, would read as a thematic break
	// (`- ---`, or `- - -` from nested lists) starts its content on the next line.
	if (rule.marker !== -1 && rule.count >= MIN_RULE_MARKERS) {
		rule.marker = 0;
		rule.count = 0;
		addRule(rule, bullet);

		return bullet + '\n';
	}

	return empty ? bullet : marker;
}

// Whether the lists that block `n` starts with can interrupt a paragraph: only ones with a first item that isn't empty
// can, and if they're ordered, only from 1. remark and Sätteri apply that to lists in other blocks too, as in `> 7. a`,
// and read them as text, where escaped text and code would turn into HTML. A block quote then starts with a line of only
// `>`, and other blocks after a blank line, which makes a tight item loose.
function canInterrupt(tree: Tree, n: number): boolean {
	for (let node = n; openEnded(tree.kind(node)); node = tree.first(node)) {
		const start = tree.number(node);
		const first = tree.first(node);

		if (
			tree.kind(node) === LIST &&
			((tree.flags(node) & ORDERED && start > -1 && start !== 1) || (first && !tree.first(first)))
		) {
			return false;
		}
	}

	return true;
}

// Whether blocks of `kind` start and end with the blocks in them, unlike ones between fences.
function openEnded(kind: number): boolean {
	return containerKind(kind) && kind !== DIRECTIVE;
}

// The last block at the end of `n`, which a line after it could continue.
function lastBlock(tree: Tree, n: number): number {
	let tail = n;

	while (openEnded(tree.kind(tail)) && tree.last(tail)) {
		tail = tree.last(tail);
	}

	return tail;
}

// Frontmatter `value` between its fences, with `\n` line endings as everywhere between blocks.
function frontmatterBlock(kind: number, value: string): string {
	const fence = kind === YAML ? '---' : '+++';

	return fence + (value ? '\n' + value.replaceAll(/\r\n?/g, '\n') : '') + '\n' + fence;
}

function addRule(rule: RuleCheck, value: string): void {
	for (let i = 0; i < value.length && rule.marker !== -1; i++) {
		const code = value.charCodeAt(i);

		if (isLineEnding(code)) {
			return;
		}

		if (isSpace(code)) {
			continue;
		}

		if (
			(code !== ASTERISK && code !== HYPHEN_MINUS && code !== LOW_LINE) ||
			(rule.marker && code !== rule.marker)
		) {
			rule.marker = -1;

			return;
		}

		rule.marker = code;
		rule.count++;
	}
}

// The first character of what `peek` looks at. A table cell reads `\|` as `|`, which can go on an email autolink from the
// text before.
function firstInCell(value: string): string {
	return value.startsWith('\\|') ? '|' : firstCharacter(value);
}
