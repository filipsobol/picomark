import { ICONS } from './icons.ts';
import type { AlertType } from './icons.ts';
import type { Plugin } from '@picomark/core';

/** Options of `alerts`. */
export type AlertsOptions = {
	/**
	 * Changes the titles shown in the alerts, for example to translate them. `{ note: 'Good to know' }` changes the title
	 * of `[!NOTE]` alerts, and the others keep their default: `Note`, `Tip`, `Important`, `Warning` or `Caution`.
	 */
	titles?: Partial<Record<AlertType, string>>;
};

const TITLES: Record<AlertType, string> = {
	note: 'Note',
	tip: 'Tip',
	important: 'Important',
	warning: 'Warning',
	caution: 'Caution',
};

/**
 * Renders blockquotes that start with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` as GitHub-style
 * alerts, with the same HTML as GitHub.
 *
 * ```ts
 * markdownToHtml('> [!NOTE]\n> Read this first.', {
 * 	plugins: [alerts()]
 * });
 * ```
 */
export function alerts(options: AlertsOptions = {}): Plugin {
	const titles = { ...TITLES, ...options.titles };

	return {
		name: '@picomark/plugin-alerts',
		blockquote(node, ctx) {
			// Like GitHub, only blockquotes at the top level are alerts.
			if (ctx.parent(node)?.type !== 'root') {
				return;
			}

			const paragraph = node.children[0];
			const [text, next] = paragraph?.type === 'paragraph' ? paragraph.children : [];
			const value = text?.type === 'text' ? text.value : '';
			const newline = value.indexOf('\n');
			const marker = newline === -1 ? value : value.slice(0, newline);
			const type = marker.slice(2, -1).toLowerCase() as AlertType;

			if (!marker.startsWith('[!') || !marker.endsWith(']') || !Object.hasOwn(TITLES, type)) {
				return;
			}

			// The marker must be alone on its line (the parser drops spaces at the end of lines), and the alert can't be empty.
			if (newline !== -1) {
				const rest = value.slice(newline + 1);

				if (rest) {
					ctx.set(text, 'value', rest);
				} else {
					ctx.remove(text);
				}
			} else if (next?.type === 'break') {
				ctx.remove(text);
				ctx.remove(next);
			} else if (!next && node.children.length > 1) {
				ctx.remove(paragraph);
			} else {
				return;
			}

			ctx.set(node, 'hName', 'div');
			ctx.setAttribute(node, 'class', ['markdown-alert', 'markdown-alert-' + type]);
			ctx.prepend(node, {
				type: 'paragraph',
				data: { hProperties: { className: ['markdown-alert-title'] } },
				children: [
					{ type: 'html', value: ICONS[type] },
					{ type: 'text', value: titles[type] },
				],
			});
		},
	};
}
