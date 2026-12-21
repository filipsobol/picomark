// Derived from mdast-util-to-hast (MIT, © Titus Wormer); see LICENSE.
import { ELEMENT_COST, weigh } from '../common/budget.ts';
import { describe } from '../common/describe.ts';
import { FootnoteIds, footnoteKey } from '../syntax/footnote.ts';
import { normalizeLabel, normalizeUri, unsafeUrl } from '../syntax/link.ts';
import { BR, htmlText } from '../syntax/raw-html.ts';
import { trimLines } from '../syntax/shared.ts';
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
	NO_START,
	UNCHECKED,
	CHECKED,
	NO_ALIGN,
	NO_ALT,
	TRUSTED,
	TYPES,
	hasChildren,
	holdsBlocks,
	looseList,
	positionOf,
} from './arena.ts';
import { ALIGN, indexDefinitions, mdastData, own, textContent } from './mdast.ts';
import type { Budget } from '../common/budget.ts';
import type { LiteOptions } from '../lite.ts';
import type { Position, Tree } from './arena.ts';
import type { Document } from './build.ts';

const TASK_CLASS = 'task-list-item';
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

const LINE_ENDING = /\r?\n|\r/g;

/** Like mdast-util-to-hast, but unsafe URLs are left out, and without `allowDangerousHtml`, raw HTML becomes text. */
export function toHast(document: Document, positions: boolean, options: HtmlOptions | undefined): HastRoot {
	if (document.stale) {
		indexDefinitions(document);
	}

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
	readonly #notes = new FootnoteIds(() => this.#document.footnotes.keys(), normalizeUri);

	constructor(document: Document, positions: boolean, options: HtmlOptions | undefined) {
		this.#document = document;
		this.#tree = document.tree;
		this.#budget = document.tree.budget;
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
				stack.push(this.#frame(child));
				continue;
			}

			stack.pop();

			const outer = stack[stack.length - 1];

			result = this.#handle(frame, outer);

			if (outer && result) {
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

	#frame(n: number): Frame {
		const kind = this.#tree.kind(n);
		// Footnotes render elsewhere, and rows convert their cells.
		const walks = hasChildren(kind) && kind !== FOOTNOTE && kind !== ROW;

		return {
			n,
			child: walks ? this.#tree.first(n) : 0,
			results: [],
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

	#element(n: number, tagName: string, properties: Record<string, unknown>, children: HastNode[]): HastNode {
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
				const value = own(tree.value(n)).replace(LINE_ENDING, ' ');
				const text = this.#patch(n, { type: 'text', value });

				// The element stands for the node.
				this.#budget.spend(ELEMENT_COST);

				return this.#element(n, 'code', {}, [text]);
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

				this.#budget.spend(content.reduce((cost, child) => cost + weigh(child), 0));

				// `applyData` adds the name and properties.
				return this.#element(n, 'div', {}, content);
			}
			case DIRECTIVE:
				return this.#element(n, 'div', {}, this.#wrap(results, true));
			default:
				throw new Error(
					`picomark: internal error, markdownToHast can't handle a ${describe(TYPES[kind] ?? kind)} node here.`,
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
			.map((part, i) => (i % 2 ? element('br', {}, []) : this.#text(own(part))))
			.filter((node) => node.value !== '');

		const name = mdastData(tree, n)?.hName;
		let result = nodes;

		if (block && nodes.length > 0) {
			result = [element('p', {}, nodes)];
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
		const value = tree.value(n) && own(tree.value(n)) + '\n';
		const lang = tree.extra(n);
		const meta = tree.label(n);
		const properties: Record<string, unknown> = {};

		if (lang) {
			properties.className = ['language-' + own(lang).split(/\s+/)[0]];
		}

		const code = element('code', properties, [{ type: 'text', value }]);

		if (meta) {
			code.data = { meta: own(meta) };
		}

		// The `pre` stands for the node.
		this.#budget.spend(weigh(code));

		return this.#patch(n, element('pre', {}, [this.#finish(n, code)]));
	}

	// Without a definition or with an unsafe URL, renders as its text.
	#resource(n: number, kind: number, results: HastNode[]): Result {
		const tree = this.#tree;
		const image = kind === IMAGE || kind === IMAGE_REF;
		const definition =
			kind === LINK || kind === IMAGE ? n : this.#document.definitions.get(normalizeLabel(tree.label(n)!));
		const alt = image && !(tree.flags(n) & NO_ALT) ? own(textContent(tree, n, this.#dangerous)) : undefined;

		if (definition === undefined || unsafeUrl(tree.value(definition))) {
			return image ? this.#text(alt ?? '') : results;
		}

		const properties = this.#resourceProperties(n, definition, image, alt);

		return this.#element(n, image ? 'img' : 'a', properties, image ? [] : results);
	}

	#resourceProperties(
		n: number,
		definition: number,
		image: boolean,
		alt: string | undefined,
	): Record<string, unknown> {
		const tree = this.#tree;
		const name = image ? 'src' : 'href';
		// Like markdownToHtml, the URL and title that plugins replaced aren't built.
		const replaced = mdastData(tree, n)?.hProperties ?? {};
		const source = tree.value(definition);
		const url = name in replaced ? '' : own(normalizeUri(source));
		let title = tree.extra(definition);

		// An empty title keeps its place among the properties for the plugin's.
		if (title !== null) {
			title = 'title' in replaced ? '' : own(title);
		}

		// A reference writes the destination and title of its definition again; a link or image only what encoding
		// adds to its own.
		if (definition !== n) {
			this.#budget.spend(url.length + (title?.length ?? 0));
		} else {
			this.#budget.spend(Math.max(0, url.length - source.length));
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
		const start = this.#tree.number(n);
		const properties: Record<string, unknown> = {};

		if (ordered && start !== 1 && start !== NO_START) {
			properties.start = start;
			this.#budget.spend(String(start).length);
		}

		if (results.some(taskItem)) {
			properties.className = [TASK_LIST_CLASS];
			this.#budget.spend(TASK_LIST_CLASS.length);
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
			href: '#user-content-fn-' + safeId,
			id: 'user-content-fnref-' + safeId + (reuse > 1 ? '-' + reuse : ''),
			dataFootnoteRef: true,
			ariaDescribedBy: ['footnote-label'],
		};
		const link = this.#patch(n, element('a', properties, [{ type: 'text', value: String(counter) }]));

		// Inside the `sup` for the node.
		this.#budget.spend(weigh(link));

		return this.#element(n, 'sup', {}, [link]);
	}

	#listItem(n: number, results: HastNode[], loose: boolean): HastNode {
		const state = this.#tree.flags(n) & (UNCHECKED | CHECKED);
		const properties: Record<string, unknown> = {};
		const children: HastNode[] = [];

		if (state) {
			if (!this.#paragraph(results[0])) {
				results.unshift(element('p', {}, []));
				this.#budget.spend(ELEMENT_COST);
			}

			const content = results[0].children!;

			if (content.length > 0) {
				content.unshift(this.#text(' '));
			}

			const input = element('input', { type: 'checkbox', checked: state === CHECKED, disabled: true }, []);

			content.unshift(input);
			properties.className = [TASK_CLASS];
			this.#budget.spend(weigh(input) + TASK_CLASS.length);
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

		// The `thead` and `tbody`.
		this.#budget.spend(2 * ELEMENT_COST);

		if (first) {
			content.push(this.#patch(head, element('thead', {}, this.#wrap([first], true))));
		}

		if (rows.length > 0) {
			const body = element('tbody', {}, this.#wrap(rows, true));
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
		const parent = tree.parent(n);
		const tagName = tree.prev(n) ? 'td' : 'th';
		const align = tree.kind(parent) === TABLE && !(tree.flags(parent) & NO_ALIGN) ? tree.value(parent) : undefined;
		const out: HastNode[] = [];
		let cell = tree.first(n);

		for (let i = 0; align === undefined ? cell : i < align.length; i++) {
			const properties: Record<string, unknown> = {};
			const alignValue = align && ALIGN[align[i]];

			if (alignValue) {
				properties.align = alignValue;
				this.#budget.spend(alignValue.length);
			}

			if (cell) {
				out.push(this.#element(cell, tagName, properties, this.#all(cell)));
				cell = tree.next(cell);
			} else {
				// Short rows are padded to the delimiter row.
				this.#budget.spend(ELEMENT_COST);
				out.push(element(tagName, properties, []));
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
		const title: HastNode = { type: 'text', value: 'Footnotes' };
		const heading = element('h2', { className: ['sr-only'], id: 'footnote-label' }, [title]);
		const list = element('ol', {}, []);
		const properties = { dataFootnotes: true, className: ['footnotes'] };
		const section = element('section', properties, [heading, this.#text('\n'), list, this.#text('\n')]);

		// Weighed before the items go in, which spent for themselves.
		this.#budget.spend(weigh({ ...section, children: [] }) + weigh(heading) + weigh(list));
		list.children = this.#wrap(items, true);

		return section;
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

		const id = 'user-content-fn-' + this.#notes.ids[i];

		this.#budget.spend(id.length);

		return this.#patch(definition, element('li', { id }, this.#wrap(content, true)));
	}

	#backReferences(i: number): HastNode[] {
		const safeId = this.#notes.ids[i];
		const numbers = this.#notes.references[i];
		const backReferences: HastNode[] = [];

		for (let count = 1; count <= numbers.length; count++) {
			if (backReferences.length > 0) {
				backReferences.push(this.#text(' '));
			}

			const children: HastNode[] = [{ type: 'text', value: '↩' }];

			if (count > 1) {
				children.push(element('sup', {}, [{ type: 'text', value: String(count) }]));
			}

			const properties = {
				href: '#user-content-fnref-' + safeId + (numbers[count - 1] > 1 ? '-' + numbers[count - 1] : ''),
				dataFootnoteBackref: '',
				ariaLabel: 'Back to reference ' + (i + 1) + (count > 1 ? '-' + count : ''),
				className: ['data-footnote-backref'],
			};
			const backReference = element('a', properties, children);

			this.#budget.spend(weigh(backReference));
			backReferences.push(backReference);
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

function taskItem({ tagName, properties }: HastNode): boolean {
	return tagName === 'li' && Array.isArray(properties!.className) && properties!.className.includes(TASK_CLASS);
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
