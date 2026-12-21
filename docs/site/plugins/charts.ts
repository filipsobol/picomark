import { readFileSync } from 'node:fs';
import type { Plugin } from '@picomark/node';

const DRAWINGS = ['public/architecture/', 'public/benchmarks/'];

// Puts our charts and drawings in the page, where they use its font and theme. Charts also get shorter bars on narrow
// screens instead of smaller text.
export const charts: Plugin = {
	name: 'charts',
	image(node, ctx) {
		if (DRAWINGS.some((folder) => node.url.startsWith(folder))) {
			const value = readFileSync(new URL(`../../${node.url}`, import.meta.url), 'utf8');

			ctx.replace(node, { type: 'html', value });
		}
	},
};
