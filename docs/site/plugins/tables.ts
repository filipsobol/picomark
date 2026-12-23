import type { Plugin } from '@picomark/node';

// Lets wide tables scroll on their own. The table can't do it itself, as then it wouldn't take the full width.
export const tables: Plugin = {
	name: 'tables',
	// Not in a `table` visitor, which would also get the new table, and wrap it again.
	after(root, ctx) {
		for (const table of ctx.descendants(root, 'table')) {
			ctx.replace(table, {
				// A quote is the simplest node that can hold a table, and `hName` makes it a `<div>`.
				type: 'blockquote',
				children: [table],
				data: { hName: 'div', hProperties: { className: ['table-scroll'] } },
			});
		}
	},
};
