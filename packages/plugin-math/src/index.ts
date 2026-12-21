import { INLINE_MATH, MATH, escapeHtml, freeRun, longestStreak } from '@picomark/core/internal';
import type { Syntax, SyntaxHooks } from '@picomark/core/internal';

const INLINE = ['language-math', 'math-inline'];
const DISPLAY = ['language-math', 'math-display'];

/**
 * Adds math: `$…$` in text, and blocks between `$$` lines. The HTML holds the LaTeX source in `code` elements, for KaTeX
 * or MathJax to render.
 *
 * ```ts
 * markdownToHtml('$x^2$', {
 * 	syntax: [math()]
 * });
 * // '<p><code class="language-math math-inline">x^2</code></p>\n'
 * ```
 */
export function math(): Syntax {
	return {
		[INLINE_MATH]: {
			html: (value) => ['code', ` class="${INLINE.join(' ')}"`, '>' + escapeHtml(value), '</code>'],
			data: (value) => ({
				hName: 'code',
				hProperties: { className: [...INLINE] },
				hChildren: [{ type: 'text', value }],
			}),
			markdown(value) {
				const fence = '$'.repeat(freeRun(value, '$'));
				// Like code, math loses a space or line ending at both ends, if there's something between them.
				const loses = /^[ \r\n]/.test(value) && /[ \r\n]$/.test(value) && /[^ \r\n]/.test(value);
				const padding = loses || value.startsWith('$') || value.endsWith('$') ? ' ' : '';

				return fence + padding + value + padding + fence;
			},
		},
		[MATH]: {
			html: (value) => ['pre', '', `><code class="${DISPLAY.join(' ')}">${escapeHtml(value)}</code>`, '</pre>\n'],
			data: (value) => ({
				hName: 'pre',
				hChildren: [
					{
						type: 'element',
						tagName: 'code',
						properties: { className: [...DISPLAY] },
						children: [{ type: 'text', value }],
					},
				],
			}),
			markdown(value, meta) {
				const fence = '$'.repeat(Math.max(longestStreak(value, '$') + 1, 2));
				// What would end the fence or be decoded.
				const info = (meta ?? '').replaceAll(/[$&\\\r\n]/g, (character) => `&#${character.charCodeAt(0)};`);

				return fence + info + '\n' + (value && value + '\n') + fence;
			},
		},
	} satisfies SyntaxHooks;
}
