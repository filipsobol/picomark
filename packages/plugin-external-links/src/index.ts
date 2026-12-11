import type { Context, NodeView, Plugin } from '@picomark/core';

/** Options of `externalLinks`. */
export type ExternalLinksOptions = {
	/**
	 * Protocols that make a link external. Replaces the default, so to add `mailto`, pass `['http', 'https',
	 * 'mailto']`. URLs that start with `//` are external too. Default: `['http', 'https']`.
	 */
	protocols?: string[];
	/** `rel` of external links, as a list or a space-separated string; `[]` sets none. Default: `['nofollow']`. */
	rel?: string[] | string;
	/** `target` of external links. When you set it, add `noopener` and `noreferrer` to `rel`. Default: none. */
	target?: '_blank' | '_parent' | '_self' | '_top';
};

const DEFAULT_PROTOCOLS = ['http', 'https'];
const DEFAULT_REL = ['nofollow'];

/**
 * Adds `rel`, and `target` if set, to links with an absolute URL, such as `https://…`, like rehype-external-links.
 *
 * ```ts
 * toHtml(markdown, { plugins: [externalLinks({ rel: ['noopener', 'noreferrer'], target: '_blank' })] });
 * ```
 */
export function externalLinks(options: ExternalLinksOptions = {}): Plugin {
	const protocols = options.protocols ?? DEFAULT_PROTOCOLS;
	const rel =
		typeof options.rel === 'string' ? options.rel.split(/\s+/).filter(Boolean) : (options.rel ?? DEFAULT_REL);
	const { target } = options;
	let definitions = new Map<string, string>();

	function mark(node: NodeView, url: string, ctx: Context): void {
		const colon = url.indexOf(':');

		// Unlike rehype-external-links, protocols match in any case, as they do in browsers.
		if (!url.startsWith('//') && !(colon > 0 && protocols.includes(url.slice(0, colon).toLowerCase()))) {
			return;
		}

		if (rel.length) {
			ctx.setAttribute(node, 'rel', rel);
		}

		if (target) {
			ctx.setAttribute(node, 'target', target);
		}
	}

	return {
		name: '@picomark/plugin-external-links',
		// A reference can come before its definition, so they are collected before the walk.
		before(root, ctx) {
			definitions = new Map();

			for (const node of ctx.descendants(root, 'definition')) {
				// The first definition of a label wins, as in CommonMark.
				if (!definitions.has(node.identifier as string)) {
					definitions.set(node.identifier as string, node.url as string);
				}
			}
		},
		link(node, ctx) {
			mark(node, node.url as string, ctx);
		},
		linkReference(node, ctx) {
			const url = definitions.get(node.identifier as string);

			if (url !== undefined) {
				mark(node, url, ctx);
			}
		},
	};
}
