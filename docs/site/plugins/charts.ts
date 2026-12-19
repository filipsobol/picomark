import { readFileSync } from 'node:fs';
import type { Plugin } from '@picomark/node';

// Puts the benchmark charts in the page, where they use its font and theme, and get shorter bars on narrow screens
// instead of smaller text.
export const charts: Plugin = {
	name: 'charts',
	image(node, ctx) {
		if (node.url.startsWith('public/benchmarks/')) {
			const value = readFileSync(new URL(`../../${node.url}`, import.meta.url), 'utf8');

			ctx.replace(node, { type: 'html', value });
		}
	},
};
