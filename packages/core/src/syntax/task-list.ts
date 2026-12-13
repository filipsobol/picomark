import { LEFT_SQUARE_BRACKET } from '../common/chars.ts';
import { CHECKED, ITEM, UNCHECKED, definitionKind } from '../common/kinds.ts';
import { TASK } from '../parse/block-data.ts';
import { isSpace, matchEnd } from './shared.ts';
import type { Block } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { HtmlRenderer } from '../render/tree.ts';
import type { Tree } from '../tree/arena.ts';

export const TASK_ITEM_CLASS = ' class="task-list-item"';

export function taskInput(state: number): string {
	if (state === CHECKED) {
		return '<input type="checkbox" checked disabled> ';
	}

	return state === UNCHECKED ? '<input type="checkbox" disabled> ' : '';
}

// A task marker starts the first paragraph of a list item and needs content after it.
const TASK_MARKER = /\[[ \txX]\][ \t\n]+(?=[^ \t\n])/y;

export function taskMarker(blocks: Blocks, paragraph: Block): void {
	if (!blocks.data.startsWith(paragraph, LEFT_SQUARE_BRACKET)) {
		return;
	}

	const data = blocks.data;
	const text = data.text(paragraph);
	const content = matchEnd(TASK_MARKER, text, 0);

	if (content === -1) {
		return;
	}

	data.setMarker(paragraph, isSpace(text.charCodeAt(1)) ? UNCHECKED : CHECKED);
	data.cutText(paragraph, content, text.length);

	data.setBase(paragraph, data.base(paragraph) + content);
	data.setFlag(blocks.tip, TASK);
	data.setFlag(blocks.stack[blocks.stack.length - 2], TASK);
}

export function rendered(tree: Tree, n: number): number {
	let sibling = n;

	while (sibling && definitionKind(tree.kind(sibling))) {
		sibling = tree.next(sibling);
	}

	return sibling;
}

export function taskCheckbox(renderer: HtmlRenderer, n: number): string {
	const tree = renderer.tree;
	const item = tree.parent(n);
	const state = tree.kind(item) === ITEM ? tree.flags(item) & (UNCHECKED | CHECKED) : 0;

	if (!state) {
		return '';
	}

	let before = tree.prev(n);

	// Back from `n`, as a walk from the first child for every paragraph would pass its definitions each time.
	while (before && definitionKind(tree.kind(before))) {
		before = tree.prev(before);
	}

	if (before || !renderer.paragraph(n)) {
		return '';
	}

	const input = taskInput(state);

	return tree.first(n) || tree.pending(n) ? input : input.trimEnd();
}
