import { createSlugger, headingText } from '@picomark/plugin-heading-ids';
import type { Content, NodeView, Plugin } from '@picomark/core';

// remark-toc's default.
const DEFAULT_HEADING = '(table[ -]of[ -])?contents?|toc';

/** A heading that the table of contents links: its depth, its text and its `id`. */
export type TocEntry = {
	depth: number;
	text: string;
	id: string;
};

/** Options of `toc`. */
export type TocOptions = {
	/**
	 * Added to the start of each generated id, as with `headingIds`. Set it for content you don't trust, as an id such
	 * as `config` makes `window.config` point to the heading. Default: `''`.
	 */
	prefix?: string;
	/**
	 * Regular expression for the text of the heading to put the list under. It must match the whole text and ignores
	 * case. Default: `'(table[ -]of[ -])?contents?|toc'`.
	 */
	heading?: string;
	/** Deepest heading rank to link. Default: `6`. */
	maxDepth?: number;
	/** Regular expression for heading texts to leave out, matched the same way as `heading`. Default: none. */
	skip?: string;
	/** Whether the list has no blank lines between items. Default: `true`. */
	tight?: boolean;
	/** Whether the lists are ordered (`1.`). Default: `false`. */
	ordered?: boolean;
	/** Called after each document with the entries of the headings the list would link, even without a list heading. */
	onEntries?: (entries: TocEntry[]) => void;
};

type Linked = { content: NodeView[]; entry: TocEntry };
type ListNode = { type: 'list'; ordered: boolean; spread: boolean; children: ItemNode[] };
type ItemNode = { type: 'listItem'; spread: boolean; children: Content[] };

/**
 * Builds a table of contents: a nested list of links to the headings, which replaces the section under a heading such
 * as `## Contents`, or entries passed to `onEntries`. Headings without an `id` get a GitHub-style one, so the links
 * work.
 *
 * ```ts
 * toHtml(markdown, { plugins: [toc({ onEntries: (entries) => console.log(entries) })] });
 * ```
 */
export function toc(options: TocOptions = {}): Plugin {
	const { prefix = '', maxDepth = 6, tight = true, ordered = false, onEntries } = options;
	const heading = wholeMatch(options.heading ?? DEFAULT_HEADING);
	const skip = options.skip === undefined ? undefined : wholeMatch(options.skip);

	return {
		name: '@picomark/plugin-toc',
		// Only here are the headings and the ids that other plugins set final.
		after(root, ctx) {
			const children = root.children;
			const indexes = new Map(children.map((child, index) => [child, index]));
			const found = Array.from(ctx.descendants(root, 'heading'), read);
			const opening = found.find(({ node, text }) => indexes.has(node) && heading.test(text))?.node;

			if (!opening && !onEntries) {
				return;
			}

			const start = opening ? indexes.get(opening)! + 1 : 0;
			// Like mdast-util-toc, links only top-level headings after the section it replaces.
			const end = opening ? sectionEnd(children, start, opening.depth as number) : 0;
			const included = new Set(children.slice(end));
			const slug = createSlugger();
			// Every heading, as GitHub numbers repeats across the whole document. Like `headingIds`, keeps existing ids.
			const withIds = found.map((entry) => ({
				...entry,
				id: String(entry.node.data?.hProperties?.id || prefix + slug(entry.text)),
			}));
			const linked: Linked[] = withIds
				.filter(
					({ node, text }) =>
						text && included.has(node) && (node.depth as number) <= maxDepth && !skip?.test(text),
				)
				.map(({ node, content, text, id }) => ({ content, entry: { depth: node.depth as number, text, id } }));

			onEntries?.(linked.map(({ entry }) => entry));

			if (linked.length === 0) {
				return;
			}

			// Every heading, not only the linked ones, so that `headingIds` keeps them all when it runs after this plugin.
			for (const { node, id } of withIds) {
				ctx.setAttribute(node, 'id', id);
			}

			if (!opening) {
				return;
			}

			for (const child of children.slice(start, end)) {
				ctx.remove(child);
			}

			ctx.insertAfter(opening, nest(linked, ordered, tight));
		},
	};
}

function wholeMatch(pattern: string): RegExp {
	return new RegExp(`^(${pattern})$`, 'i');
}

function read(node: NodeView): { node: NodeView; content: NodeView[]; text: string } {
	// Without what screen readers skip, such as the links that `headingIds` adds with `autolink`.
	const content = node.children.filter((child) => !hidden(child));

	return { node, content, text: content.map(headingText).join('') };
}

function sectionEnd(children: readonly NodeView[], start: number, depth: number): number {
	const next = children
		.slice(start)
		.findIndex((child) => child.type === 'heading' && (child.depth as number) <= depth);

	return next === -1 ? children.length : start + next;
}

function hidden(node: NodeView): boolean {
	const properties = node.data?.hProperties;

	return properties !== undefined && String(properties.ariaHidden ?? properties['aria-hidden']) === 'true';
}

// Nests the entries by depth like mdast-util-toc: the shallowest ones make the outer list, and a skipped rank gets an
// item without a link.
function nest(linked: Linked[], ordered: boolean, tight: boolean): ListNode {
	const minDepth = linked.reduce((min, { entry }) => Math.min(min, entry.depth), Infinity);
	const list = (): ListNode => ({ type: 'list', ordered, spread: false, children: [] });
	const root = list();

	for (const { content, entry } of linked) {
		let parent = root;

		for (let depth = minDepth; depth < entry.depth; depth++) {
			if (parent.children.length === 0) {
				parent.children.push({ type: 'listItem', spread: false, children: [] });
			}

			const item = parent.children.at(-1)!;
			let sublist = item.children.at(-1) as ListNode | undefined;

			if (sublist?.type !== 'list') {
				sublist = list();
				item.children.push(sublist);
				item.spread = !tight;
				parent.spread = !tight;
			}

			parent = sublist;
		}

		const link = { type: 'link', url: `#${entry.id}`, children: linkText(content) };

		parent.children.push({ type: 'listItem', spread: false, children: [{ type: 'paragraph', children: [link] }] });
	}

	return root;
}

// Links and footnote references can't be inside a link. Views can't be spread, so copies of parents list their fields.
function linkText(content: readonly NodeView[]): Content[] {
	return content.flatMap((node): Content[] => {
		if (node.type === 'link' || node.type === 'linkReference') {
			return linkText(node.children);
		}

		if (node.type === 'footnoteReference') {
			return [];
		}

		return node.children.length > 0
			? [{ type: node.type, data: node.data, children: linkText(node.children) }]
			: [node];
	});
}
