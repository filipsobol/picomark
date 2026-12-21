import type { Plugin } from '@picomark/node';

// Bold text on a line of its own, such as `**Input**`, is the title of the code block below it. The styles join code
// blocks with titles into one box.
export const codeTitles: Plugin = {
	name: 'code-titles',
	paragraph(node, ctx) {
		if (node.children.length === 1 && node.children[0].type === 'strong') {
			ctx.setAttribute(node, 'class', 'code-title');
		}
	},
};
