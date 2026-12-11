import type { Plugin } from '@picomark/core';

/** Options of `highlight`. */
export type HighlightOptions = {
	/**
	 * Highlights a code block. `lang` and `meta` are the first word and the rest of the fence's info string, or `null`.
	 * Returns complete HTML, written as is without escaping or sanitizing, or `undefined` to render the block as usual.
	 * Must be synchronous.
	 */
	highlight: (code: string, lang: string | null, meta: string | null) => string | undefined;
	/**
	 * Wraps the returned HTML in `<pre><code class="language-…">`, for highlighters that return only the highlighted code,
	 * such as highlight.js and Prism. Without it, the HTML replaces the whole block, like the `<pre>` that Shiki returns.
	 * Default: `false`.
	 */
	wrap?: boolean;
};

/**
 * Replaces code blocks with the HTML that `options.highlight` returns for them, so you can use the highlighter of your
 * choice.
 *
 * ```ts
 * highlight({
 * 	highlight: (code, lang) =>
 * 		lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : undefined,
 * 	wrap: true,
 * });
 * ```
 */
export function highlight(options: HighlightOptions): Plugin {
	return {
		name: '@picomark/plugin-highlight',
		code(node, ctx) {
			const code = node.value as string;
			const lang = node.lang as string | null;
			const html = options.highlight(code, lang, node.meta as string | null);

			if (html === undefined) {
				return;
			}

			ctx.replace(node, { type: 'html', value: options.wrap ? wrapInPre(html, code, lang) : html });
		},
	};
}

// Like picomark's own `<pre><code>`, which ends code with a newline.
function wrapInPre(html: string, code: string, lang: string | null): string {
	// Escaped like picomark's own attributes.
	const attribute =
		lang === null
			? ''
			: ` class="language-${lang.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}"`;

	return `<pre><code${attribute}>${html}${code ? '\n' : ''}</code></pre>`;
}
