// Tree helpers that the fuzz oracles share.
import type { MdastNode } from '@picomark/node';

/**
 * The nodes of `tree` in document order. `rendered` leaves out what markdownToHtml doesn't write in place: footnote
 * definitions, and body cells beyond the header's.
 */
export function walk(tree: MdastNode, rendered = false): MdastNode[] {
	const all: MdastNode[] = [];

	for (const stack = [tree]; stack.length;) {
		const node = stack.pop()!;

		if (rendered && node.type === 'footnoteDefinition') {
			continue;
		}

		all.push(node);

		const width = node.type === 'table' ? node.children![0].children!.length : 0;
		const children =
			rendered && width
				? node.children!.map((row) => ({ ...row, children: row.children!.slice(0, width) }))
				: node.children;

		if (children) {
			stack.push(...children.toReversed());
		}
	}

	return all;
}

/** For `nodes` in document order: the node a link or image reference points to (the first definition of its label). */
export function resolver(nodes: MdastNode[]): (reference: MdastNode) => MdastNode | undefined {
	const definitions = new Map<string, MdastNode>();

	for (const node of nodes) {
		const key = String(node.identifier).toUpperCase();

		if (node.type === 'definition' && !definitions.has(key)) {
			definitions.set(key, node);
		}
	}

	return (reference) => definitions.get(String(reference.identifier).toUpperCase());
}
