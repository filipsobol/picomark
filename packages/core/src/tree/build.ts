import { Budget } from '../common/budget.ts';
import { CARRIAGE_RETURN, DOLLAR_SIGN, LINE_FEED } from '../common/chars.ts';
import { describe } from '../common/describe.ts';
import { mergeSyntax } from '../common/syntax.ts';
import { ROOT_BLOCK } from '../parse/block-data.ts';
import { BlockTree } from '../parse/block-tree.ts';
import { Blocks } from '../parse/block.ts';
import { scanFrontmatter } from '../parse/frontmatter.ts';
import { Inline } from '../parse/inline.ts';
import { firstWord, fenceMeta } from '../syntax/code.ts';
import { footnoteKey } from '../syntax/footnote.ts';
import { isOrdered } from '../syntax/list-item.ts';
import { skipSpace, withoutBom, sourceOffset } from '../syntax/shared.ts';
import { buildTable, renderTable } from '../syntax/table.ts';
import {
	Tree,
	takeData,
	ROOT,
	QUOTE,
	LIST,
	ITEM,
	PARAGRAPH,
	HEADING,
	RULE,
	CODE,
	MATH,
	DIRECTIVE,
	LABEL,
	HTML,
	TABLE,
	FOOTNOTE,
	DEFINITION,
	ORDERED,
	SPREAD,
	LOOSE,
	NEWLINE,
	FENCE,
	TEXT,
	TYPES,
	YAML,
	TOML,
} from './arena.ts';
import { InlineBuilder } from './inline-tree.ts';
import type { SyntaxOptions } from '../lite.ts';
import type { Block, BlockData } from '../parse/block-data.ts';
import type { Definition } from '../parse/block-tree.ts';
import type { InlineRenderer } from '../render/inline.ts';

export type Document = {
	tree: Tree;
	root: number;
	// The first definition node of each normalized label, and of each footnote key.
	definitions: Map<string, number>;
	footnotes: Map<string, number>;
	// Edits added, removed or changed definitions, so the maps need rebuilding and pending content needs building.
	stale: boolean;
	// `markdownToHtml`: what building pending inline content needs (see `Tree.pending`), and the parsed definitions
	// that `renderPending` renders it with while they're unchanged.
	lazy: Lazy | undefined;
};

type Lazy = {
	blocks: BlockData;
	inline: InlineBuilder;
	direct: Inline;
};

// `positions` collects line starts while parsing; without it, positions that plugins read scan the source. `lazy` leaves
// the content of paragraphs, headings and tables unbuilt until something needs it (see `buildPending`), and reuses the
// arena's storage, so only `markdownToHtml`, whose tree doesn't outlive the call, may set it.
export function parse(
	markdown: string,
	options: SyntaxOptions | undefined,
	positions: boolean,
	lazy = false,
): Document {
	const source = withoutBom(markdown);
	const matter = (options?.frontmatter ?? true) ? scanFrontmatter(source) : null;
	const budget = new Budget(markdown.length);
	const syntax = mergeSyntax(options?.syntax);
	const blockTree = new BlockTree();
	const blocks = new Blocks(source, options?.gfm ?? true, blockTree, syntax);
	const lines = positions ? [0] : undefined;

	blocks.parse(matter ? matter.content : 0, lines);

	const tree = new Tree(budget, source, lazy ? takeData() : undefined, syntax);

	tree.lines = lines;

	const root = tree.makeNode(ROOT, 0, 0, source.length);

	if (matter) {
		tree.append(root, tree.make(matter.kind === 'yaml' ? YAML : TOML, 0, matter.value, null, null, 0, matter.end));
	}

	const inline = new InlineBuilder(new Inline(blocks, tree));
	const document: Document = {
		tree,
		root,
		definitions: new Map(),
		footnotes: new Map(),
		stale: false,
		lazy: lazy ? { blocks: blocks.data, inline, direct: new Inline(blocks) } : undefined,
	};

	buildBlocks(document, blocks, blockTree.definitions, inline);

	if (!lazy) {
		blocks.data.release();
	}

	return document;
}

function buildBlocks(document: Document, blocks: Blocks, definitions: Definition[], inline: InlineBuilder): void {
	const tree = document.tree;
	const data = blocks.data;
	const parents = [document.root];
	const containers = [ROOT_BLOCK];
	const cursors = [data.next(ROOT_BLOCK)];
	let next = 0;

	while (parents.length) {
		const top = parents.length - 1;
		const parent = parents[top];
		const container = containers[top];
		const block = cursors[top];
		const last = block >= (container === ROOT_BLOCK ? data.size : data.end(container));

		if (last) {
			parents.pop();
			containers.pop();
			cursors.pop();
			continue;
		}

		cursors[top] = data.end(block);

		// Definitions go where their paragraph was. They're in source order, like the blocks here.
		for (; definitions[next]?.block === block; next++) {
			addDefinition(document, definitions[next], parent);
		}

		if (data.kind(block) === DEFINITION) {
			continue;
		}

		const n = blockNode(tree, data, block);

		tree.append(parent, n);

		switch (data.kind(block)) {
			case FOOTNOTE:
				addFootnote(document, data.text(block), n);
			// falls through
			case QUOTE:
			case LIST:
			case ITEM:
			case DIRECTIVE:
				parents.push(n);
				containers.push(block);
				cursors.push(data.next(block));
				break;
			case PARAGRAPH:
			case HEADING:
				// Task paragraphs build now, as their position depends on their content.
				if (document.lazy !== undefined && !data.marker(block)) {
					tree.setPending(n, block);
				} else {
					inlineContent(tree, inline, n, data, block);
				}

				break;
			case TABLE:
				if (document.lazy !== undefined) {
					tree.setPending(n, block);
				} else {
					buildTable(tree, inline, data, block, n);
				}

				break;
		}
	}
}

function addDefinition(document: Document, definition: Definition, parent: number): void {
	const { label, key, url, title, start, end } = definition;
	const n = document.tree.make(DEFINITION, 0, url, title, label, start, end);

	document.tree.append(parent, n);

	if (!document.definitions.has(key)) {
		document.definitions.set(key, n);
	}
}

function addFootnote(document: Document, label: string, n: number): void {
	const key = footnoteKey(label);

	if (!document.footnotes.has(key)) {
		document.footnotes.set(key, n);
	}
}

function inlineContent(tree: Tree, inline: InlineBuilder, n: number, data: BlockData, block: Block): void {
	const text = data.inlineText(block);
	const anchors = data.anchors(block);

	inline.build(text, n, anchors, data.base(block));

	// remark-gfm moves a task paragraph's start past the marker only when its content starts with text.
	if (data.marker(block) && tree.kind(tree.first(n)) !== TEXT) {
		tree.setStart(n, data.start(block));
	}
}

// Builds the pending content of `n`, or of every paragraph, heading and table in its subtree. The nodes count as born with
// their block, so a walk doesn't take them for inserted ones.
export function buildPending(document: Document, n: number): void {
	const lazy = document.lazy;

	if (lazy === undefined) {
		return;
	}

	const tree = document.tree;
	const pass = tree.pass;

	for (let node = n; node;) {
		const kind = tree.kind(node);
		const block = tree.pending(node);

		if (block !== 0 && !tree.removed(node)) {
			tree.setPending(node, 0);
			tree.pass = tree.born(node);

			if (kind === TABLE) {
				buildTable(tree, lazy.inline, lazy.blocks, block, node);
			} else {
				inlineContent(tree, lazy.inline, node, lazy.blocks, block);
			}
		}

		// Tables, paragraphs and headings hold only inline content.
		node = tree.following(node, n, kind !== PARAGRAPH && kind !== HEADING && kind !== TABLE);
	}

	tree.pass = pass;

	if (n === document.root) {
		lazy.blocks.release();
		document.lazy = undefined;
	}
}

export function renderPending(
	html: string,
	document: Document,
	renderer: InlineRenderer | undefined,
	n: number,
): string {
	const block = document.tree.pending(n);

	if (block === 0) {
		return html;
	}

	const { blocks } = document.lazy!;

	return blocks.kind(block) === TABLE
		? renderTable(renderer!, html, blocks.text(block), blocks.info(block))
		: renderer!.render(html, blocks.inlineText(block));
}

function blockNode(tree: Tree, data: BlockData, block: Block): number {
	const kind = data.kind(block);
	const start = data.start(block);
	const stop = data.stop(block);

	switch (kind) {
		case QUOTE:
			return tree.makeNode(QUOTE, 0, start, stop);
		case LIST: {
			const ordered = isOrdered(data.marker(block));
			const flags = (ordered ? ORDERED : 0) | (data.flags(block) & (SPREAD | LOOSE));
			const n = tree.makeNode(LIST, flags, start, stop);

			if (ordered) {
				tree.setNumber(n, data.count(block));
			}

			return n;
		}
		case ITEM: {
			const child = data.next(block);
			const task = child < data.end(block) && data.kind(child) === PARAGRAPH ? data.marker(child) : 0;

			return tree.makeNode(ITEM, (data.flags(block) & SPREAD) | task, start, stop);
		}
		case FOOTNOTE:
			return tree.make(FOOTNOTE, 0, '', null, data.text(block), start, stop);
		case PARAGRAPH: {
			// With its brackets.
			if (data.hasFlag(block, LABEL)) {
				return tree.makeNode(PARAGRAPH, LABEL, start, stop);
			}

			const text = data.base(block) + skipSpace(data.text(block), 0);

			return tree.makeNode(PARAGRAPH, 0, sourceOffset(data.anchors(block), text), stop);
		}
		case HEADING:
			return tree.makeNode(HEADING, data.count(block), start, stop);
		case DIRECTIVE:
			return tree.make(DIRECTIVE, 0, data.info(block), null, null, start, stop);
		case RULE:
			return tree.makeNode(RULE, 0, start, stop);
		case FENCE:
		case CODE: {
			const text = data.text(block).replaceAll('\0', '\uFFFD');
			const newline = text.endsWith('\n');
			const info = data.info(block);
			const math = data.marker(block) === DOLLAR_SIGN;
			const lang = math ? '' : firstWord(info);
			const meta = kind === FENCE ? fenceMeta(info, lang) : null;

			return tree.make(
				math ? MATH : CODE,
				newline ? NEWLINE : 0,
				newline ? text.slice(0, -1) : text,
				lang || null,
				meta,
				start,
				stop,
			);
		}
		case HTML: {
			const text = data.text(block);
			// Raw HTML that runs to the end keeps the final line ending, like remark.
			const last = tree.source.charCodeAt(tree.source.length - 1);
			const whole = stop === tree.source.length && (last === LINE_FEED || last === CARRIAGE_RETURN);
			const value = (whole ? text : text.slice(0, -1)).replaceAll('\0', '\uFFFD');

			return tree.make(HTML, whole ? 0 : NEWLINE, value, null, null, start, stop);
		}
		case TABLE:
			return tree.make(TABLE, 0, data.info(block), null, null, start, stop);
		default:
			throw new Error(
				`picomark: internal error, the Markdown parser can't handle a ${describe(TYPES[kind])} block here.`,
			);
	}
}
