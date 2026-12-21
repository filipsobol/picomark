import type { ShikiTransformer } from 'shiki/core';

const CLASSES: Record<string, string> = { '+': 'added', '-': 'removed' };

/** Takes the `+` and `-` markers out of a diff, so its code can be highlighted, and puts them back in the output. */
export function parseDiff(diff: string): { code: string; transformer: ShikiTransformer } {
	const lines = diff.split('\n');

	return {
		code: lines.map((line) => line.slice(1)).join('\n'),
		transformer: {
			pre(node) {
				this.addClassToHast(node, 'diff');
			},
			line(node, number) {
				const marker = lines[number - 1]?.[0] ?? '';

				node.children.unshift({
					type: 'element',
					tagName: 'span',
					properties: { class: 'marker' },
					children: [{ type: 'text', value: marker }],
				});

				if (CLASSES[marker]) {
					this.addClassToHast(node, CLASSES[marker]);
				}
			},
		},
	};
}
