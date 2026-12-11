import type { Content, Context, NodeView, Plugin } from '@picomark/core';

/** Options of the link that `autolink` adds to each heading. */
export type AutolinkOptions = {
	/**
	 * Where the link goes: first in the heading (`'prepend'`), last (`'append'`) or around its content (`'wrap'`).
	 * Default: `'prepend'`.
	 */
	behavior?: 'prepend' | 'append' | 'wrap';
	/**
	 * Content of a prepended or appended link: a string or mdast nodes. Default: an empty `<span class="icon
	 * icon-link">`.
	 */
	content?: Content | Content[];
	/**
	 * HTML attributes of the link, with HTML names (`aria-hidden`) or hast names (`ariaHidden`). Default:
	 * `aria-hidden="true"` and `tabindex="-1"` when prepending or appending, none when wrapping.
	 */
	properties?: Record<string, string | number | boolean | string[]>;
};

/** Options of `headingIds`. */
export type HeadingIdsOptions = {
	/**
	 * Added to the start of each generated id and its link, such as `'h-'`. Set it for content you don't trust, as an
	 * id such as `config` makes `window.config` point to the heading. Default: `''`.
	 */
	prefix?: string;
	/** Adds a link to the heading's id inside each heading: `true` for the defaults, or options. Default: `false`. */
	autolink?: boolean | AutolinkOptions;
};

// Like github-slugger, removes all but letters (Alphabetic, so `Ⓐ` stays), marks, decimal digits, connector punctuation,
// spaces and hyphens.
const NOT_SLUG = /[^\p{Alpha}\p{M}\p{Nd}\p{Pc} -]/gu;
// Like TanStack Markdown and Pandoc, for headings without letters or digits, such as `## 🎉`.
const EMPTY_SLUG = 'section';
const DEFAULT_CONTENT: Content = { type: 'html', value: '<span class="icon icon-link"></span>' };
const DEFAULT_PROPERTIES = { ariaHidden: 'true', tabIndex: -1 };

/**
 * Returns a function that turns heading text into a GitHub-style slug, numbering repeats (`a`, `a-1`, `a-2`). An empty
 * slug becomes `section`.
 */
export function createSlugger(): (text: string) => string {
	const occurrences = new Map<string, number>();

	return (text) => {
		const base = text.toLowerCase().replace(NOT_SLUG, '').replaceAll(' ', '-') || EMPTY_SLUG;
		let slug = base;

		// A heading can read like a numbered slug (`a-1`), so count on until one is free.
		while (occurrences.has(slug)) {
			const count = occurrences.get(base)! + 1;

			occurrences.set(base, count);
			slug = `${base}-${count}`;
		}

		occurrences.set(slug, 0);

		return slug;
	};
}

/**
 * Gives each heading a GitHub-style `id` (`## Hello world` → `id="hello-world"`), and optionally a link to it. Keeps an
 * id that another plugin set.
 *
 * ```ts
 * toHtml('## Usage', { plugins: [headingIds({ autolink: true })] });
 * ```
 */
export function headingIds(options: HeadingIdsOptions = {}): Plugin {
	const { prefix = '' } = options;
	const autolink = options.autolink === true ? {} : options.autolink;

	return {
		name: '@picomark/plugin-heading-ids',
		// At the end rather than in a visitor, so repeats are numbered in document order even where other plugins inserted
		// headings, which the walk visits last.
		after(root, ctx) {
			const slug = createSlugger();

			for (const node of ctx.descendants(root, 'heading')) {
				// Like rehype-slug, keeps an id set by another plugin, and doesn't count it as taken.
				const id = (node.data?.hProperties?.id as string | undefined) || prefix + slug(headingText(node));

				ctx.setAttribute(node, 'id', id);

				if (autolink && node.children.length > 0) {
					addLink(node, id, autolink, ctx);
				}
			}
		},
	};
}

function addLink(heading: NodeView, id: string, autolink: AutolinkOptions, ctx: Context): void {
	const children = heading.children;
	const behavior = autolink.behavior ?? 'prepend';
	const link = {
		type: 'link',
		url: `#${id}`,
		children: behavior === 'wrap' ? children : [autolink.content ?? DEFAULT_CONTENT].flat(),
		data: { hProperties: autolink.properties ?? (behavior === 'wrap' ? {} : DEFAULT_PROPERTIES) },
	};

	if (behavior === 'append') {
		ctx.insertAfter(children.at(-1)!, link);
	} else {
		ctx.insertBefore(children[0], link);
	}

	if (behavior === 'wrap') {
		children.forEach((child) => ctx.remove(child));
	}
}

/**
 * The text of a node as `headingIds` slugs it, like rehype-slug: unlike `ctx.textContent`, without inline HTML and
 * image descriptions. For plugins that need the same text as the slugs.
 */
export function headingText(heading: NodeView): string {
	const stack = [heading];
	let text = '';

	// A stack rather than recursion, so deeply nested emphasis can't overflow the call stack.
	for (let node = stack.pop(); node; node = stack.pop()) {
		if (node.type === 'text' || node.type === 'inlineCode') {
			text += node.value as string;
		} else if (node.type !== 'html') {
			pushReversed(stack, node.children);
		}
	}

	return text;
}

// A loop rather than `push(...children)`, which runs out of call stack for many children.
function pushReversed(stack: NodeView[], children: readonly NodeView[]): void {
	for (let i = children.length - 1; i >= 0; i--) {
		stack.push(children[i]);
	}
}
