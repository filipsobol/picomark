import type { Content, Plugin } from '@picomark/core';

const BREAK = { type: 'break' };

/**
 * Turns every soft line break into a hard break (`<br />`), as in GitHub comments, like remark-breaks.
 * Code, inline code, raw HTML and image alt text stay as written.
 *
 * ```ts
 * toHtml('Roses are red\nViolets are blue', { plugins: [breaks()] });
 * // '<p>Roses are red<br />\nViolets are blue</p>\n'
 * ```
 */
export function breaks(): Plugin {
	return {
		name: '@picomark/plugin-breaks',
		text(node, ctx) {
			const value = node.value as string;

			// The text it inserts has no line endings, so the next pass leaves it alone.
			if (!value.includes('\n')) {
				return;
			}

			const [first, ...rest] = value.split('\n');
			// Like remark-breaks, no empty text nodes next to a line ending at the start or end of the text.
			const content: Content[] = first ? [first] : [];

			for (const part of rest) {
				content.push(BREAK);

				if (part) {
					content.push(part);
				}
			}

			ctx.replace(node, content);
		},
	};
}
