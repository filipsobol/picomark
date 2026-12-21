import type { Plugin } from '@picomark/node';

// Lets wide tables scroll on their own. The table can't do it itself, as then it wouldn't take the full width.
export const tables: Plugin = {
	name: 'tables',
	table(node, ctx) {
		ctx.insertBefore(node, { type: 'html', value: '<div class="table-scroll">' });
		ctx.insertAfter(node, { type: 'html', value: '</div>' });
	},
};
