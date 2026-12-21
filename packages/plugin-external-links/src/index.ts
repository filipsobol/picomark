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
 * markdownToHtml(markdown, {
 * 	plugins: [externalLinks({ rel: ['noopener', 'noreferrer'], target: '_blank' })]
 * });
 * ```
 */
export function externalLinks(options: ExternalLinksOptions = {}): Plugin {
	const protocols = options.protocols ?? DEFAULT_PROTOCOLS;
	const rel =
		typeof options.rel === 'string' ? options.rel.split(/\s+/).filter(Boolean) : (options.rel ?? DEFAULT_REL);
	const { target } = options;

	function mark(node: NodeView, url: string, ctx: Context): void {
		// Unlike rehype-external-links, protocols match in any case, as they do in browsers. Many references can share a
		// long URL, so this reads only its start.
		if (
			!url.startsWith('//') &&
			!protocols.some((protocol) => url.slice(0, protocol.length + 1).toLowerCase() === protocol + ':')
		) {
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
		link(node, ctx) {
			mark(node, node.url, ctx);
		},
		// After the walk, as visitors of other plugins can change definitions that come after their references.
		after(root, ctx) {
			for (const node of ctx.descendants(root, 'linkReference')) {
				const definition = ctx.definition(node);

				if (definition) {
					mark(node, definition.url, ctx);
				}
			}
		},
	};
}
