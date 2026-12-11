// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.

import { BREAK, TEXT } from '../tree/arena.ts';
import { collapse, toText } from './text.ts';
import type { Converter } from './converter.ts';

export function input(state: Converter, n: number): void {
	const hast = state.hast;
	let value = collapse(hast.attribute(n, 'value'));

	switch (hast.attribute(n, 'hidden') === undefined ? hast.attribute(n, 'type') : 'hidden') {
		case 'checkbox':
		case 'radio':
			value = hast.attribute(n, 'checked') !== undefined ? '[x]' : '[ ]';
			break;
		// The page doesn't show the value of these.
		case 'file':
		case 'hidden':
		case 'image':
		case 'password':
			return;
	}

	if (value) {
		state.leaf(TEXT, n, value);
	}
}

// The text of the selected options. Without one, a dropdown shows its first option that isn't disabled.
export function select(state: Converter, n: number): void {
	const hast = state.hast;
	const options: number[] = [];

	// Options in options, which only the DOM can have, don't count: their text would repeat at every level.
	for (let node = hast.first(n); node; node = hast.following(node, n, !hast.is(node, 'option'))) {
		if (hast.is(node, 'option')) {
			options.push(node);
		}
	}

	let selected = options.filter((option) => hast.attribute(option, 'selected') !== undefined);

	if (hast.attribute(n, 'multiple') === undefined) {
		selected = selected.slice(-1);

		if (!selected.length && !(Number.parseInt(hast.attribute(n, 'size') ?? '', 10) > 1)) {
			const enabled = (node: number) => node === n || hast.attribute(node, 'disabled') === undefined;

			selected = options.filter((option) => enabled(option) && enabled(hast.parent(option))).slice(0, 1);
		}
	}

	const text = selected
		.map((option) => collapse(toText(hast, option)) || collapse(hast.attribute(option, 'label')))
		.join(', ');

	if (text) {
		state.leaf(TEXT, n, text);
	}
}

export function textarea(state: Converter, n: number): void {
	const out = state.out;
	let breaks = 0;

	for (const text of toText(state.hast, n).split(/\r\n|\r|\n/)) {
		const line = collapse(text);

		if (line) {
			for (let i = 0; i < breaks; i++) {
				out.push(state.tree.makeNode(BREAK));
			}

			out.push(state.text(line));
			breaks = 1;
		} else if (breaks) {
			breaks = 2;
		}
	}
}
