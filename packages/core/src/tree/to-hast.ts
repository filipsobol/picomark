// Derived from mdast-util-to-hast (MIT, © Titus Wormer); see LICENSE.
import { ELEMENT_COST } from '../common/budget.ts';
import { describe } from '../common/describe.ts';
import { FootnoteIds, backReferenceLabel, footnoteKey, noteAnchor, referenceAnchor } from '../syntax/footnote.ts';
import { linkTarget, normalizeUri } from '../syntax/link.ts';
import { BR, htmlText } from '../syntax/raw-html.ts';
import { spaces, trimLines } from '../syntax/shared.ts';
import { rowAligns } from '../syntax/table.ts';
import { TASK_CLASS } from '../syntax/task-list.ts';
import {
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
	HTML,
	TABLE,
	ROW,
	CELL,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	EMPHASIS,
	STRONG,
	DELETE,
	INLINE_CODE,
	INLINE_MATH,
	LINK,
	IMAGE,
	LINK_REF,
	IMAGE_REF,
	FOOTNOTE_REF,
	BREAK,
	YAML,
	TOML,
	ORDERED,
	UNCHECKED,
	CHECKED,
	NEWLINE,
	NO_ALT,
	TRUSTED,
	TYPES,
	hasChildren,
	holdsBlocks,
	looseList,
	positionOf,
} from './arena.ts';
import { ALIGN, mdastData, own, refreshDefinitions, taskList, textContent } from './mdast.ts';
import type { Budget } from '../common/budget.ts';
import type { LiteOptions } from '../lite.ts';
import type { Position, Tree } from './arena.ts';
import type { Document } from './build.ts';

const TASK_LIST_CLASS = 'contains-task-list';

/** A plain hast node, as remark-rehype produces it. */
export type HastNode = {
	type: string;
	tagName?: string;
	properties?: Record<string, unknown>;
	children?: HastNode[];
	value?: string;
	position?: Position;
	data?: Record<string, unknown>;
};
/** The root of a hast tree. */
export type HastRoot = HastNode & { type: 'root'; children: HastNode[] };

type Result = HastNode | HastNode[] | undefined;
// A node being converted: its next child, or 0, what the ones before it became, and whether it's a loose list.
type Frame = { n: number; child: number; results: HastNode[]; loose: boolean };

type HtmlOptions = Pick<LiteOptions, 'allowDangerousHtml'>;

/** Like mdast-util-to-hast, but unsafe URLs are left out, and without `allowDangerousHtml`, raw HTML becomes text. */
export function toHast(document: Document, positions: boolean, options: HtmlOptions | undefined): HastRoot {
	refreshDefinitions(document);

	const result = new HastBuilder(document, positions, options).run();

	document.tree.release();

	return result;
}

class HastBuilder {
	readonly #document: Document;
	readonly #tree: Tree;
	readonly #budget: Budget;
	readonly #positions: boolean;
	readonly #dangerous: boolean;
	// Paragraphs that show raw HTML.
	readonly #blocks = new Set<HastNode>();
	readonly #notes: FootnoteIds;
	// Normalized reference labels, as documents often reference the same label many times.
	readonly #keys = new Map<string, string>();

	constructor(document: Document, positions: boolean, options: HtmlOptions | undefined) {
		this.#document = document;
		this.#tree = document.tree;
		this.#budget = document.tree.budget;
		this.#notes = new FootnoteIds(document.footnotes);
		this.#positions = positions;
		this.#dangerous = options?.allowDangerousHtml === true;
	}

	run(): HastRoot {
		const result = this.#convert(this.#document.root) as HastRoot;
		const foot = this.#footer();

		if (foot) {
			result.children.push(this.#text('\n'), foot);
		}

		return result;
	}

	// A text node that the tree has no node for, which spends as one.
	#text(value: string): HastNode {
		this.#budget.spend(ELEMENT_COST + value.length);

		return { type: 'text', value };
	}

	#wrap(nodes: HastNode[], loose: boolean): HastNode[] {
		const result: HastNode[] = [];

		for (const node of nodes) {
			if (loose || result.length > 0) {
				result.push(this.#text('\n'));
			}

			result.push(node);
		}

		if (loose) {
			result.push(this.#text('\n'));
		}

		return result;
	}

	#convert(root: number): Result {
		const tree = this.#tree;
		const stack = [this.#frame(root)];
		let result: Result;

		while (stack.length) {
			const frame = stack[stack.length - 1];
			const child = frame.child;

			if (child) {
				frame.child = tree.next(child);
				stack.push(this.#frame(child, frame));
				continue;
			}

			stack.pop();

			const outer = stack[stack.length - 1];

			result = this.#handle(frame, outer);

			if (outer && result && result !== outer.results) {
				add(outer.results, result);
			}
		}

		return result;
	}

	#all(n: number): HastNode[] {
		const results: HastNode[] = [];

		for (let child = this.#tree.first(n); child; child = this.#tree.next(child)) {
			const result = this.#convert(child);

			if (result) {
				add(results, result);
			}
		}

		return results;
	}

	#frame(n: number, outer?: Frame): Frame {
		const kind = this.#tree.kind(n);
		// Footnotes render elsewhere, and rows convert their cells.
		const walks = hasChildren(kind) && kind !== FOOTNOTE && kind !== ROW;
		// The content of a dropped link goes straight into its parent, as copying it at each level of nested links would
		// take quadratic time.
		const dropped = (kind === LINK || kind === LINK_REF) && !linkTarget(this.#document, n, this.#keys);

		return {
			n,
			child: walks ? this.#tree.first(n) : 0,
			results: dropped && outer ? outer.results : [],
			loose: kind === LIST && looseList(this.#tree, n),
		};
	}

	#patch(n: number, to: HastNode): HastNode {
		const position = this.#positions ? positionOf(this.#tree, n) : undefined;

		if (position) {
			to.position = position;
		}

		return to;
	}

	// An element that the tree has no node for, which spends as one.
	#extra(tagName: string, properties: Record<string, unknown>, children: HastNode[]): HastNode {
		this.#budget.spend(ELEMENT_COST);
		this.#spendProperties(properties);

		return element(tagName, properties, children);
	}

	#spendProperties(properties: Record<string, unknown>): void {
		for (const key in properties) {
			this.#budget.spend(String(properties[key]).length);
		}
	}

	#element(n: number, tagName: string, properties: Record<string, unknown>, children: HastNode[]): HastNode {
		this.#spendProperties(properties);

		const position = this.#positions ? positionOf(this.#tree, n) : undefined;

		return applyData(mdastData(this.#tree, n), element(tagName, properties, children, position));
	}

	#handle({ n, results }: Frame, outer: Frame | undefined): Result {
		const tree = this.#tree;
		const kind = tree.kind(n);

		switch (kind) {
			case ROOT:
				return this.#patch(n, { type: 'root', children: this.#wrap(results, false) });
			case QUOTE:
				return this.#element(n, 'blockquote', {}, this.#wrap(results, true));
			case BREAK:
				return [this.#element(n, 'br', {}, []), this.#text('\n')];
			case CODE:
				return this.#code(n);
			case DELETE:
				return this.#element(n, 'del', {}, results);
			case EMPHASIS:
				return this.#element(n, 'em', {}, results);
			case STRONG:
				return this.#element(n, 'strong', {}, results);
			case PARAGRAPH:
				return this.#element(n, 'p', {}, results);
			case HEADING:
				return this.#element(n, 'h' + tree.flags(n), {}, results);
			case RULE:
				return this.#element(n, 'hr', {}, []);
			case FOOTNOTE_REF:
				return this.#footnoteReference(n);
			case HTML:
				return this.#html(n);
			case IMAGE:
			case IMAGE_REF:
			case LINK:
			case LINK_REF:
				return this.#resource(n, kind, results);
			case INLINE_CODE: {
				const text = this.#text(own(spaces(tree.value(n))));

				return this.#element(n, 'code', {}, [this.#patch(n, text)]);
			}
			case LIST:
				return this.#list(n, results);
			case ITEM:
				return this.#listItem(n, results, outer?.loose ?? false);
			case TABLE:
				return this.#table(n, results);
			case ROW:
				return this.#tableRow(n);
			case CELL:
				// Only for cells outside rows, which build their cells.
				return this.#element(n, 'td', {}, results);
			case TEXT:
				return this.#finish(n, { type: 'text', value: trimLines(own(tree.value(n))) });
			case DEFINITION:
			case FOOTNOTE:
			case YAML:
			case TOML:
				return undefined;
			case INLINE_MATH:
			case MATH: {
				const content = (mdastData(tree, n)!.hChildren ?? []) as HastNode[];

				// The `code` element and text in it.
				this.#budget.spend(2 * ELEMENT_COST + tree.value(n).length);

				// `applyData` adds the name and properties.
				return this.#element(n, 'div', {}, content);
			}
			case DIRECTIVE:
				return this.#element(n, 'div', {}, this.#wrap(results, true));
			default:
				throw new Error(
					`picomark: internal error, markdownToHast can't handle a ${describe(TYPES[kind satisfies never])} node here.`,
				);
		}
	}

	#html(n: number): Result {
		const tree = this.#tree;
		const value = tree.value(n);

		if (this.#dangerous || tree.flags(n) & TRUSTED) {
			return this.#finish(n, { type: 'raw', value: own(value) });
		}

		const block = holdsBlocks(tree.kind(tree.parent(n)));
		const text = htmlText(value);
		const nodes = (block ? text.trim() : text)
			.split(BR)
			.map((part, i) => (i % 2 ? this.#extra('br', {}, []) : this.#text(own(part))))
			.filter((node) => node.value !== '');

		const name = mdastData(tree, n)?.hName;
		let result = nodes;

		if (block && nodes.length > 0) {
			result = [this.#extra('p', {}, nodes)];
			this.#blocks.add(result[0]);
		}

		result.forEach((node) => this.#patch(n, node));

		// Like in the HTML, `hName` wraps the paragraph of a block instead of renaming it.
		return typeof name === 'string' ? this.#element(n, name, {}, result) : result;
	}

	// Whether `node` is from a paragraph, and not from a block of raw HTML.
	#paragraph(node: HastNode | undefined): boolean {
		return node?.tagName === 'p' && !this.#blocks.has(node);
	}

	#finish(n: number, result: HastNode): HastNode {
		return applyData(mdastData(this.#tree, n), this.#patch(n, result));
	}

	#code(n: number): HastNode {
		const tree = this.#tree;
		// Unlike in remark-rehype, code of one blank line keeps it.
		const value = own(tree.value(n)) + (tree.flags(n) & NEWLINE ? '\n' : '');
		const lang = tree.extra(n);
		const meta = tree.label(n);
		const properties: Record<string, unknown> = {};

		if (lang) {
			properties.className = ['language-' + own(lang).split(/\s+/)[0]];
		}

		const code = this.#extra('code', properties, [this.#text(value)]);

		if (meta) {
			code.data = { meta: own(meta) };
		}

		return this.#patch(n, element('pre', {}, [this.#finish(n, code)]));
	}

	// Without a definition or with an unsafe URL, renders as its text.
	#resource(n: number, kind: number, results: HastNode[]): Result {
		const tree = this.#tree;
		const image = kind === IMAGE || kind === IMAGE_REF;
		const target = linkTarget(this.#document, n, this.#keys);
		const alt = image && !(tree.flags(n) & NO_ALT) ? own(textContent(tree, n, this.#dangerous, ' ')) : undefined;

		if (!target) {
			return image ? this.#text(alt ?? '') : results;
		}

		const properties = this.#resourceProperties(n, target, image, alt);

		return this.#element(n, image ? 'img' : 'a', properties, image ? [] : results);
	}

	#resourceProperties(n: number, target: number, image: boolean, alt: string | undefined): Record<string, unknown> {
		const tree = this.#tree;
		const name = image ? 'src' : 'href';
		// Like markdownToHtml, the URL and title that plugins replaced aren't built.
		const replaced = mdastData(tree, n)?.hProperties ?? {};
		const source = tree.value(target);
		const url = name in replaced ? '' : own(normalizeUri(source));
		let title = tree.extra(target);

		// An empty title keeps its place among the properties for the plugin's.
		if (title !== null) {
			title = 'title' in replaced ? '' : own(title);
		}

		// Literal keys keep the object's shape constant, which a computed key doesn't.
		const properties: Record<string, unknown> = image ? { src: url } : { href: url };

		if (alt !== undefined) {
			properties.alt = alt;
		}

		if (title !== null) {
			properties.title = title;
		}

		return properties;
	}

	#list(n: number, results: HastNode[]): HastNode {
		const ordered = (this.#tree.flags(n) & ORDERED) !== 0;
		const start = this.#tree.starts.get(n);
		const properties: Record<string, unknown> = {};

		if (start !== undefined && start !== 1) {
			properties.start = start;
		}

		if (taskList(this.#tree, n)) {
			properties.className = [TASK_LIST_CLASS];
		}

		return this.#element(n, ordered ? 'ol' : 'ul', properties, this.#wrap(results, true));
	}

	// A footnote reference, or nothing if a plugin removed the footnote.
	#footnoteReference(n: number): Result {
		const key = footnoteKey(this.#tree.label(n)!);

		if (!this.#document.footnotes.has(key)) {
			return undefined;
		}

		const { number: counter, id: safeId, count: reuse } = this.#notes.add(key);
		const properties = {
			href: '#' + noteAnchor(safeId),
			id: referenceAnchor(safeId, reuse),
			dataFootnoteRef: true,
			ariaDescribedBy: ['footnote-label'],
		};
		const link = this.#patch(n, this.#extra('a', properties, [this.#text(String(counter))]));

		return this.#element(n, 'sup', {}, [link]);
	}

	#listItem(n: number, results: HastNode[], loose: boolean): HastNode {
		const state = this.#tree.flags(n) & (UNCHECKED | CHECKED);
		const properties: Record<string, unknown> = {};
		const children: HastNode[] = [];

		if (state) {
			if (!this.#paragraph(results[0])) {
				results.unshift(this.#extra('p', {}, []));
			}

			const content = results[0].children!;

			if (content.length > 0) {
				content.unshift(this.#text(' '));
			}

			const input = this.#extra('input', { type: 'checkbox', checked: state === CHECKED, disabled: true }, []);

			content.unshift(input);
			properties.className = [TASK_CLASS];
		}

		for (let i = 0; i < results.length; i++) {
			const child = results[i];

			if (loose || i !== 0 || !this.#paragraph(child)) {
				children.push(this.#text('\n'));
			}

			if (this.#paragraph(child) && !loose) {
				for (const item of child.children!) {
					children.push(item);
				}
			} else {
				children.push(child);
			}
		}

		const tail = results[results.length - 1];

		if (tail && (loose || !this.#paragraph(tail))) {
			children.push(this.#text('\n'));
		}

		return this.#element(n, 'li', properties, children);
	}

	#table(n: number, rows: HastNode[]): HastNode {
		const tree = this.#tree;
		const head = tree.first(n);
		const first = rows.shift();
		const content: HastNode[] = [];

		if (first) {
			content.push(this.#patch(head, this.#extra('thead', {}, this.#wrap([first], true))));
		}

		if (rows.length > 0) {
			const body = this.#extra('tbody', {}, this.#wrap(rows, true));
			const start = this.#positions && positionOf(tree, tree.next(head));
			const end = this.#positions && positionOf(tree, tree.last(n));

			if (start && end) {
				body.position = { start: start.start, end: end.end };
			}

			content.push(body);
		}

		return this.#element(n, 'table', {}, this.#wrap(content, true));
	}

	#tableRow(n: number): HastNode {
		const tree = this.#tree;
		const tagName = tree.prev(n) ? 'td' : 'th';
		const align = rowAligns(tree, n);
		const out: HastNode[] = [];
		let cell = tree.first(n);

		for (let i = 0; align === undefined ? cell : i < align.length; i++) {
			const properties: Record<string, unknown> = {};
			const alignValue = align && ALIGN[align[i]];

			if (alignValue) {
				properties.align = alignValue;
			}

			if (cell) {
				out.push(this.#element(cell, tagName, properties, this.#all(cell)));
				cell = tree.next(cell);
			} else {
				// Short rows are padded to the delimiter row.
				out.push(this.#extra(tagName, properties, []));
			}
		}

		return this.#element(n, 'tr', {}, this.#wrap(out, true));
	}

	#footer(): HastNode | undefined {
		const found: { definition: number; content: HastNode[]; i: number }[] = [];

		// Definitions may reference further footnotes, which extends the order while this loop runs.
		for (const [i, key] of this.#notes.order.entries()) {
			const definition = this.#document.footnotes.get(key)!;

			found.push({ definition, content: this.#all(definition), i });
		}

		if (found.length === 0) {
			return undefined;
		}

		// Only now are all references known, which the items link back to.
		const items = found.map(({ definition, content, i }) => this.#footnote(definition, content, i));
		const heading = this.#extra('h2', { className: ['sr-only'], id: 'footnote-label' }, [this.#text('Footnotes')]);
		const list = this.#extra('ol', {}, this.#wrap(items, true));
		const properties = { dataFootnotes: true, className: ['footnotes'] };

		return this.#extra('section', properties, [heading, this.#text('\n'), list, this.#text('\n')]);
	}

	#footnote(definition: number, content: HastNode[], i: number): HastNode {
		const tail = content[content.length - 1];
		let target = content;

		if (this.#paragraph(tail)) {
			target = tail.children!;

			const last = target[target.length - 1];

			if (last && last.type === 'text') {
				last.value += ' ';
				this.#budget.spend(1);
			} else {
				target.push(this.#text(' '));
			}
		}

		for (const item of this.#backReferences(i)) {
			target.push(item);
		}

		const id = noteAnchor(this.#notes.ids[i]);

		return this.#patch(definition, this.#extra('li', { id }, this.#wrap(content, true)));
	}

	#backReferences(i: number): HastNode[] {
		const safeId = this.#notes.ids[i];
		const numbers = this.#notes.references[i];
		const backReferences: HastNode[] = [];

		for (let count = 1; count <= numbers.length; count++) {
			if (backReferences.length > 0) {
				backReferences.push(this.#text(' '));
			}

			const children = [this.#text('↩')];

			if (count > 1) {
				children.push(this.#extra('sup', {}, [this.#text(String(count))]));
			}

			const properties = {
				href: '#' + referenceAnchor(safeId, numbers[count - 1]),
				dataFootnoteBackref: '',
				ariaLabel: backReferenceLabel(i + 1, count),
				className: ['data-footnote-backref'],
			};

			backReferences.push(this.#extra('a', properties, children));
		}

		return backReferences;
	}
}

function element(
	tagName: string,
	properties: Record<string, unknown>,
	content: HastNode[],
	position?: Position,
): HastNode {
	// A copy of their exact size, as pushing leaves most arrays with 17 slots.
	const children = content.slice();

	// Literals with all the fields, as adding one later takes more memory.
	return position
		? { type: 'element', tagName, properties, children, position }
		: { type: 'element', tagName, properties, children };
}

function add(results: HastNode[], result: HastNode | HastNode[]): void {
	if (Array.isArray(result)) {
		for (const item of result) {
			results.push(item);
		}
	} else {
		results.push(result);
	}
}

// Like remark-rehype: `hName` renames an element or wraps another node in one, then `hProperties` apply to the element.
function applyData(data: ReturnType<typeof mdastData>, to: HastNode): HastNode {
	if (!data) {
		return to;
	}

	let result = to;

	if (typeof data.hName === 'string') {
		if (result.type === 'element') {
			result.tagName = own(data.hName);
		} else {
			result = element(own(data.hName), {}, [result]);
		}
	}

	if (result.type === 'element' && data.hProperties) {
		// Cloning also copies strings that are slices of the source, which would keep all of it in memory.
		Object.assign(result.properties!, structuredClone(data.hProperties));
	}

	return result;
}
