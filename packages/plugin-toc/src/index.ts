import { createSlugger, headingText } from '@picomark/plugin-heading-ids';
import type { Content, Context, NodeView, Plugin } from '@picomark/core';

const COMMENT = /^\s*<!--\s*toc\s*-->\s*$/i;

/** A heading that the table of contents links: its depth, its text and its `id`. */
export type TocEntry = {
	depth: number;
	text: string;
	id: string;
};

/** Options of `toc`. */
export type TocOptions = {
	/**
	 * Added to the start of each generated ID, as with `headingIds`. Set it for content you don't trust, as an ID such
	 * as `config` makes `window.config` point to the heading. Default: `''`.
	 */
	prefix?: string;
	/**
	 * Regular expression for the text of a heading to put the list under if the document has no `<!-- toc -->`, such as
	 * `'contents'`. It must match the whole text and ignores case. Default: none, so only the comment adds a list.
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
	/**
	 * Called after each document with the entries of the headings that the list links, or of all top-level headings if
	 * there's no place for a list. `maxDepth` and `skip` apply to both.
	 */
	onEntries?: (entries: TocEntry[]) => void;
};

type Heading = NodeView<'heading'>;
type Linked = { content: NodeView[]; entry: TocEntry };
type ListNode = { type: 'list'; ordered: boolean; spread: boolean; children: ItemNode[] };
type ItemNode = { type: 'listItem'; spread: boolean; children: Content[] };

/**
 * Builds a table of contents: a nested list of links to the top-level headings after it. The list goes after a
 * `<!-- toc -->` comment, or else under the heading set with `heading`, and replaces only a list that's already there.
 * `onEntries` gets the entries to render them yourself. Headings without an `id` get a GitHub-style one, so the links
 * work.
 *
 * ```ts
 * markdownToHtml(markdown, {
 * 	plugins: [toc({ onEntries: (entries) => console.log(entries) })]
 * });
 * ```
 */
export function toc(options: TocOptions = {}): Plugin {
	const { prefix = '', maxDepth = 6, tight = true, ordered = false, onEntries } = options;
	const heading = wholeMatch(options.heading);
	const skip = wholeMatch(options.skip);

	return {
		name: '@picomark/plugin-toc',
		// Only here are the headings and the ids that other plugins set final.
		after(root, ctx) {
			const children = root.children;
			const comment = children.find(
				(child) => (child.type === 'html' || child.type === 'raw') && COMMENT.test(child.value),
			);
			const spot =
				comment ?? children.find((child) => child.type === 'heading' && heading?.test(read(child, ctx).text));

			if (!spot && !onEntries) {
				return;
			}

			const found = Array.from(ctx.descendants(root, 'heading'), (node) => read(node, ctx));
			const start = spot ? children.indexOf(spot) + 1 : 0;
			// Like mdast-util-toc, links only top-level headings after the list, without subheadings of a matched heading.
			const end = spot?.type === 'heading' ? sectionEnd(children, start, spot.depth) : start;
			const included = new Set(children.slice(end));
			const slug = createSlugger();
			// Every heading, as GitHub numbers repeats across the whole document. Like `headingIds`, keeps existing ids.
			const withIds = found.map((entry) => ({
				...entry,
				id: String(ctx.getAttribute(entry.node, 'id') || prefix + slug(entry.text)),
			}));
			const linked: Linked[] = withIds
				.filter(({ node, text }) => text && included.has(node) && node.depth <= maxDepth && !skip?.test(text))
				.map(({ node, content, text, id }) => ({ content, entry: { depth: node.depth, text, id } }));

			onEntries?.(linked.map(({ entry }) => entry));

			if (linked.length === 0) {
				return;
			}

			// Every heading, not only the linked ones, so that `headingIds` keeps them all when it runs after this plugin.
			for (const { node, id } of withIds) {
				ctx.setAttribute(node, 'id', id);
			}

			if (!spot) {
				return;
			}

			const next = children[start];

			if (next?.type === 'list') {
				ctx.remove(next);
			}

			ctx.insertAfter(spot, nest(linked, ordered, tight));
		},
	};
}

function wholeMatch(pattern: string | undefined): RegExp | undefined {
	return pattern === undefined ? undefined : new RegExp(`^(${pattern})$`, 'i');
}

function read(node: Heading, ctx: Context): { node: Heading; content: NodeView[]; text: string } {
	// Without what screen readers skip, such as the links that `headingIds` adds with `autolink`.
	const content = node.children.filter((child) => String(ctx.getAttribute(child, 'aria-hidden')) !== 'true');

	return { node, content, text: content.map(headingText).join('') };
}

function sectionEnd(children: readonly NodeView[], start: number, depth: number): number {
	const next = children.slice(start).findIndex((child) => child.type === 'heading' && child.depth <= depth);

	return next === -1 ? children.length : start + next;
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
