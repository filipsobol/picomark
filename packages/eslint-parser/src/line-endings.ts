import type { MdastNode } from '@picomark/node';

const FIELDS = ['value', 'alt', 'title', 'label'];

/**
 * Trees from picomark always have `\n` in their strings. This puts back the line endings of `source` in the fields that
 * ESLint rules may compare with the source. It leaves out `data`, which is only for rendering math as HTML.
 */
export function restoreLineEndings(root: MdastNode, source: string): void {
	if (!source.includes('\r')) {
		return;
	}

	const endings = source.match(/\r\n?|\n/g)!;
	const nodes = [root];

	for (const node of nodes) {
		for (const field of FIELDS) {
			const value = node[field];

			if (typeof value === 'string' && value.includes('\n')) {
				// Only a guess for titles, and for text with `&#10;`. It's wrong only if the source mixes line endings.
				let line = firstLine(node, source);

				node[field] = value.replaceAll('\n', () => endings[line++] ?? endings[0]);
			}
		}

		for (const child of node.children ?? []) {
			nodes.push(child);
		}
	}
}

// The index of the line where the text of `node` starts, which is after the opening fence if it has one.
function firstLine(node: MdastNode, source: string): number {
	const { line, offset } = node.position!.start;
	const fenced =
		node.type === 'yaml' ||
		node.type === 'toml' ||
		node.type === 'math' ||
		(node.type === 'code' && (source[offset] === '`' || source[offset] === '~'));

	return fenced ? line : line - 1;
}
