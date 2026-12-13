// Derived from mdast-util-to-hast (MIT, © Titus Wormer); see LICENSE.
import { ELEMENT_COST, weigh } from '../common/budget.ts';
import { describe } from '../common/describe.ts';
import { FootnoteIds } from '../syntax/footnote.ts';
import { foldCase, normalizeUri } from '../syntax/link.ts';
import { trimLines } from '../syntax/shared.ts';
import { itemLoose } from './mdast.ts';
import type { Budget } from '../common/budget.ts';
import type { Position } from './arena.ts';
import type { MdastNode } from './mdast.ts';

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
type Frame = {
	node: MdastNode;
	parent: MdastNode | undefined;
	index: number;
	next: number;
	limit: number;
	results: HastNode[];
};

const LINE_ENDING = /\r?\n|\r/g;

/** Like mdast-util-to-hast with `allowDangerousHtml`. */
export function mdastToHast(tree: MdastNode, budget: Budget): HastRoot {
	return new HastBuilder(tree, budget).run();
}

class HastBuilder {
	private readonly tree: MdastNode;
	private readonly budget: Budget;
	private readonly definitions = new Map<string, MdastNode>();
	private readonly footnotes = new Map<string, MdastNode>();
	private readonly notes = new FootnoteIds(() => this.footnotes.keys(), normalizeUri);
	// The looseness of each list, so wide documents don't rescan them.
	private readonly loose = new Map<MdastNode, boolean>();

	constructor(tree: MdastNode, budget: Budget) {
		this.tree = tree;
		this.budget = budget;

		const stack = [tree];

		while (stack.length) {
			const node = stack.pop()!;

			if (node.type === 'definition' || node.type === 'footnoteDefinition') {
				const id = foldCase(String(node.identifier));
				const map = node.type === 'definition' ? this.definitions : this.footnotes;

				if (!map.has(id)) {
					map.set(id, node);
				}
			}

			const children = node.children;

			if (children) {
				for (let i = children.length - 1; i >= 0; i--) {
					stack.push(children[i]);
				}
			}
		}
	}

	run(): HastRoot {
		const result = this.convert(this.tree, undefined) as HastRoot;
		const foot = this.footer();

		if (foot) {
			result.children.push(this.text('\n'), foot);
		}

		return result;
	}

	// A text node that the tree has no node for, which spends as one.
	private text(value: string): HastNode {
		this.budget.spend(ELEMENT_COST + value.length);

		return { type: 'text', value };
	}

	private wrap(nodes: HastNode[], loose: boolean): HastNode[] {
		const result: HastNode[] = [];

		for (const node of nodes) {
			if (loose || result.length > 0) {
				result.push(this.text('\n'));
			}

			result.push(node);
		}

		if (loose) {
			result.push(this.text('\n'));
		}

		return result;
	}

	private convert(node: MdastNode, parent: MdastNode | undefined): Result {
		const top = this.frame(node, parent);
		const stack: Frame[] = [top];
		let result: Result;

		while (stack.length) {
			const frame = stack[stack.length - 1];
			const children = frame.node.children;

			if (children && frame.next < frame.limit) {
				const index = frame.next++;

				stack.push(this.frame(children[index], frame.node, index));
				continue;
			}

			stack.pop();
			result = this.handle(frame);

			const outer = stack[stack.length - 1];

			if (outer && result) {
				add(outer.results, result);
			}
		}

		return result;
	}

	private all(node: MdastNode): HastNode[] {
		const results: HastNode[] = [];

		for (const child of node.children ?? []) {
			const result = this.convert(child, node);

			if (result) {
				add(results, result);
			}
		}

		return results;
	}

	private frame(node: MdastNode, parent: MdastNode | undefined, index = 0): Frame {
		const children = node.children;
		// Definitions render elsewhere, and rows convert their cells.
		const limit =
			children && node.type !== 'definition' && node.type !== 'footnoteDefinition' && node.type !== 'tableRow'
				? children.length
				: 0;

		return { node, parent, index, next: 0, limit, results: [] };
	}

	private patch(from: MdastNode, to: HastNode): HastNode {
		if (from.position) {
			const { start, end } = from.position;

			to.position = { start: { ...start }, end: { ...end } };
		}

		return to;
	}

	private element(
		node: MdastNode,
		tagName: string,
		properties: Record<string, unknown>,
		children: HastNode[],
	): HastNode {
		return this.finish(node, element(tagName, properties, children));
	}

	private handle({ node, parent, index, results }: Frame): Result {
		switch (node.type) {
			case 'root':
				return this.patch(node, { type: 'root', children: this.wrap(results, false) });
			case 'blockquote':
				return this.element(node, 'blockquote', {}, this.wrap(results, true));
			case 'break':
				return [this.element(node, 'br', {}, []), this.text('\n')];
			case 'code':
				return this.code(node);
			case 'delete':
				return this.element(node, 'del', {}, results);
			case 'emphasis':
				return this.element(node, 'em', {}, results);
			case 'strong':
				return this.element(node, 'strong', {}, results);
			case 'paragraph':
				return this.element(node, 'p', {}, results);
			case 'heading':
				return this.element(node, 'h' + node.depth, {}, results);
			case 'thematicBreak':
				return this.element(node, 'hr', {}, []);
			case 'footnoteReference':
				return this.footnoteReference(node);
			case 'html':
				return this.finish(node, { type: 'raw', value: node.value as string });
			case 'image':
			case 'imageReference':
			case 'link':
			case 'linkReference':
				return this.resource(node, results);
			case 'inlineCode': {
				const value = (node.value as string).replace(LINE_ENDING, ' ');
				const text = this.patch(node, { type: 'text', value });

				// The element stands for the node.
				this.budget.spend(ELEMENT_COST);

				return this.element(node, 'code', {}, [text]);
			}
			case 'list':
				return this.list(node, results);
			case 'listItem':
				return this.listItem(node, parent, results);
			case 'table':
				return this.table(node, results);
			case 'tableRow':
				return this.tableRow(node, parent, index);
			case 'tableCell':
				// Only for cells outside rows, which build their cells.
				return this.element(node, 'td', {}, results);
			case 'text':
				return this.finish(node, { type: 'text', value: trimLines(String(node.value)) });
			case 'definition':
			case 'footnoteDefinition':
			case 'yaml':
			case 'toml':
				return undefined;
			default:
				// Like remark-rehype for nodes it doesn't know; `applyData` adds the name and properties.
				if (node.data?.hName) {
					const given = (node.data.hChildren ?? []) as HastNode[];

					this.budget.spend(given.reduce((cost, child) => cost + weigh(child), 0));

					return this.element(node, 'div', {}, node.children ? this.wrap(results, true) : given);
				}

				throw new Error(
					`picomark: internal error, markdownToHast can't handle a ${describe(node.type)} node here.`,
				);
		}
	}

	private finish(node: MdastNode, result: HastNode): HastNode {
		return applyData(node, this.patch(node, result));
	}

	private code(node: MdastNode): HastNode {
		const value = node.value ? node.value + '\n' : '';
		const properties: Record<string, unknown> = {};

		if (node.lang) {
			properties.className = ['language-' + (node.lang as string).split(/\s+/)[0]];
		}

		const code = element('code', properties, [{ type: 'text', value }]);

		if (node.meta) {
			code.data = { meta: node.meta };
		}

		// The `pre` stands for the node.
		this.budget.spend(weigh(code));

		return this.patch(node, element('pre', {}, [this.finish(node, code)]));
	}

	// A reference without a definition renders as its text.
	private resource(node: MdastNode, results: HastNode[]): Result {
		let definition: MdastNode | undefined = node;

		if (node.type === 'imageReference' || node.type === 'linkReference') {
			definition = this.definitions.get(foldCase(String(node.identifier)));

			if (!definition) {
				return node.type === 'linkReference'
					? results
					: this.text((node.alt as string | null | undefined) ?? '');
			}
		}

		const image = node.type === 'image' || node.type === 'imageReference';
		const properties = this.resourceProperties(node, definition, image);

		return this.element(node, image ? 'img' : 'a', properties, image ? [] : results);
	}

	private resourceProperties(node: MdastNode, definition: MdastNode, image: boolean): Record<string, unknown> {
		const name = image ? 'src' : 'href';
		// Like markdownToHtml, the URL and title that plugins replaced aren't built.
		const replaced = (node.data?.hProperties ?? {}) as Record<string, unknown>;
		const source = (definition.url as string) || '';
		const url = name in replaced ? '' : normalizeUri(source);
		let title = definition.title as string | null | undefined;

		// An empty title keeps its place among the properties for the plugin's.
		if (title !== null && title !== undefined && 'title' in replaced) {
			title = '';
		}

		// A reference writes the destination and title of its definition again; a link or image only what encoding
		// adds to its own.
		if (definition !== node) {
			this.budget.spend(url.length + (title?.length ?? 0));
		} else {
			this.budget.spend(Math.max(0, url.length - source.length));
		}

		// Literal keys keep the object's shape constant, which a computed key doesn't.
		const properties: Record<string, unknown> = image ? { src: url } : { href: url };

		if (image && node.alt !== null && node.alt !== undefined) {
			properties.alt = node.alt;
		}

		if (title !== null && title !== undefined) {
			properties.title = title;
		}

		return properties;
	}

	private list(node: MdastNode, results: HastNode[]): HastNode {
		const properties: Record<string, unknown> = {};

		if (typeof node.start === 'number' && node.start !== 1) {
			properties.start = node.start;
			this.budget.spend(String(node.start).length);
		}

		if (results.some(taskItem)) {
			properties.className = [TASK_LIST_CLASS];
			this.budget.spend(TASK_LIST_CLASS.length);
		}

		return this.element(node, node.ordered ? 'ol' : 'ul', properties, this.wrap(results, true));
	}

	// A footnote reference, or nothing if a plugin removed the footnote.
	private footnoteReference(node: MdastNode): Result {
		const key = foldCase(String(node.identifier));

		if (!this.footnotes.has(key)) {
			return undefined;
		}

		const { number: counter, id: safeId, count: reuse } = this.notes.add(key);
		const properties = {
			href: '#user-content-fn-' + safeId,
			id: 'user-content-fnref-' + safeId + (reuse > 1 ? '-' + reuse : ''),
			dataFootnoteRef: true,
			ariaDescribedBy: ['footnote-label'],
		};
		const link = this.patch(node, element('a', properties, [{ type: 'text', value: String(counter) }]));

		// Inside the `sup` for the node.
		this.budget.spend(weigh(link));

		return this.element(node, 'sup', {}, [link]);
	}

	private listItem(node: MdastNode, parent: MdastNode | undefined, results: HastNode[]): HastNode {
		let loose = this.loose.get(parent!);

		if (loose === undefined) {
			this.loose.set(parent!, (loose = listLoose(parent!)));
		}

		const properties: Record<string, unknown> = {};
		const children: HastNode[] = [];

		if (typeof node.checked === 'boolean') {
			if (results[0]?.tagName !== 'p') {
				results.unshift(element('p', {}, []));
				this.budget.spend(ELEMENT_COST);
			}

			const content = results[0].children!;

			if (content.length > 0) {
				content.unshift(this.text(' '));
			}

			const input = element('input', { type: 'checkbox', checked: node.checked, disabled: true }, []);

			content.unshift(input);
			properties.className = [TASK_CLASS];
			this.budget.spend(weigh(input) + TASK_CLASS.length);
		}

		for (let i = 0; i < results.length; i++) {
			const child = results[i];

			if (loose || i !== 0 || child.tagName !== 'p') {
				children.push(this.text('\n'));
			}

			if (child.tagName === 'p' && !loose) {
				for (const item of child.children!) {
					children.push(item);
				}
			} else {
				children.push(child);
			}
		}

		const tail = results[results.length - 1];

		if (tail && (loose || tail.tagName !== 'p')) {
			children.push(this.text('\n'));
		}

		return this.element(node, 'li', properties, children);
	}

	private table(node: MdastNode, rows: HastNode[]): HastNode {
		const first = rows.shift();
		const content: HastNode[] = [];
		const children = node.children!;

		// The `thead` and `tbody`.
		this.budget.spend(2 * ELEMENT_COST);

		if (first) {
			content.push(this.patch(children[0], element('thead', {}, this.wrap([first], true))));
		}

		if (rows.length > 0) {
			const body = element('tbody', {}, this.wrap(rows, true));
			const start = children[1]?.position?.start;
			const end = children[children.length - 1]?.position?.end;

			if (start && end) {
				body.position = { start: { ...start }, end: { ...end } };
			}

			content.push(body);
		}

		return this.element(node, 'table', {}, this.wrap(content, true));
	}

	private tableRow(node: MdastNode, parent: MdastNode | undefined, index: number): HastNode {
		const tagName = index === 0 ? 'th' : 'td';
		const align = parent?.type === 'table' ? (parent.align as (string | null)[]) : undefined;
		const cells = node.children!;
		const length = align ? align.length : cells.length;
		const out: HastNode[] = [];

		for (let i = 0; i < length; i++) {
			const cell = cells[i];
			const properties: Record<string, unknown> = {};
			const alignValue = align ? align[i] : undefined;

			if (alignValue) {
				properties.align = alignValue;
				this.budget.spend(alignValue.length);
			}

			if (cell) {
				out.push(this.element(cell, tagName, properties, this.all(cell)));
			} else {
				// Short rows are padded to the delimiter row.
				this.budget.spend(ELEMENT_COST);
				out.push(element(tagName, properties, []));
			}
		}

		return this.element(node, 'tr', {}, this.wrap(out, true));
	}

	private footer(): HastNode | undefined {
		const found: { definition: MdastNode; content: HastNode[]; i: number }[] = [];

		// Definitions may reference further footnotes, which extends the order while this loop runs.
		for (const [i, key] of this.notes.order.entries()) {
			const definition = this.footnotes.get(key)!;

			found.push({ definition, content: this.all(definition), i });
		}

		if (found.length === 0) {
			return undefined;
		}

		// Only now are all references known, which the items link back to.
		const items = found.map(({ definition, content, i }) => this.footnote(definition, content, i));
		const title: HastNode = { type: 'text', value: 'Footnotes' };
		const heading = element('h2', { className: ['sr-only'], id: 'footnote-label' }, [title]);
		const list = element('ol', {}, []);
		const properties = { dataFootnotes: true, className: ['footnotes'] };
		const section = element('section', properties, [heading, this.text('\n'), list, this.text('\n')]);

		// Weighed before the items go in, which spent for themselves.
		this.budget.spend(weigh({ ...section, children: [] }) + weigh(heading) + weigh(list));
		list.children = this.wrap(items, true);

		return section;
	}

	private footnote(definition: MdastNode, content: HastNode[], i: number): HastNode {
		const tail = content[content.length - 1];
		let target = content;

		if (tail?.tagName === 'p') {
			target = tail.children!;

			const last = target[target.length - 1];

			if (last && last.type === 'text') {
				last.value += ' ';
				this.budget.spend(1);
			} else {
				target.push(this.text(' '));
			}
		}

		for (const item of this.backReferences(i)) {
			target.push(item);
		}

		const id = 'user-content-fn-' + this.notes.ids[i];

		this.budget.spend(id.length);

		return this.patch(definition, element('li', { id }, this.wrap(content, true)));
	}

	private backReferences(i: number): HastNode[] {
		const safeId = this.notes.ids[i];
		const numbers = this.notes.references[i];
		const backReferences: HastNode[] = [];

		for (let count = 1; count <= numbers.length; count++) {
			if (backReferences.length > 0) {
				backReferences.push(this.text(' '));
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

			this.budget.spend(weigh(backReference));
			backReferences.push(backReference);
		}

		return backReferences;
	}
}

function element(tagName: string, properties: Record<string, unknown>, children: HastNode[]): HastNode {
	return { type: 'element', tagName, properties, children };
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
function applyData(from: MdastNode, to: HastNode): HastNode {
	const data = from.data;

	if (!data) {
		return to;
	}

	let result = to;

	if (typeof data.hName === 'string') {
		if (result.type === 'element') {
			result.tagName = data.hName;
		} else {
			result = element(data.hName, {}, [result]);
		}
	}

	if (result.type === 'element' && data.hProperties) {
		Object.assign(result.properties!, structuredClone(data.hProperties));
	}

	return result;
}

function listLoose(node: MdastNode): boolean {
	return node.type === 'list' && (node.spread === true || node.children!.some(itemLoose));
}
