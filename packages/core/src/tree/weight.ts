import type { AttributeValue } from '../common/attributes.ts';
import type { Document } from './build.ts';

// The characters of the strings of the nodes in the subtree of `root`, plus one per node. Pending inline content counts
// as the text it's parsed from.
export function weight(document: Document, root: number): number {
	let sum = 0;

	for (let n = root; n; n = document.tree.following(n, root, true)) {
		sum += nodeWeight(document, n);
	}

	return sum;
}

export function childrenWeight(document: Document, n: number): number {
	let sum = 0;

	for (let child = document.tree.first(n); child; child = document.tree.next(child)) {
		sum += weight(document, child);
	}

	return sum;
}

function nodeWeight(document: Document, n: number): number {
	const attributes = document.tree.attributes?.get(n);
	let sum = fieldsWeight(document, n);

	if (attributes !== undefined) {
		for (const [name, { value }] of attributes) {
			sum += attributeWeight(name, value);
		}
	}

	return sum;
}

// Without its attributes.
export function fieldsWeight({ tree, lazy }: Document, n: number): number {
	const pending = tree.pending(n);

	return (
		1 +
		tree.value(n).length +
		(tree.extra(n)?.length ?? 0) +
		(tree.label(n)?.length ?? 0) +
		(tree.insertedLabels?.get(n)?.length ?? 0) +
		(tree.hNames?.get(n)?.length ?? 0) +
		(pending ? lazy!.blocks.textLength(pending) : 0)
	);
}

export function attributeWeight(name: string, value: AttributeValue): number {
	return name.length + String(value).length;
}
