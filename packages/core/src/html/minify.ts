import { SPACE } from '../common/chars.ts';
import { BLOCK, CONTENT, PRE, ROOT, SKIPPABLE, TEXT, group } from './hast.ts';
import { collapseWhitespace, emptyLinkLabel } from './text.ts';
import type { Hast } from './hast.ts';

/**
 * Collapses white space in text as browsers do: a space goes at the start and end of a block and after another space,
 * and so does text that becomes empty. The root node (1) is a hast root, or an element or text converted on its own.
 */
export function minifyWhitespace(hast: Hast): void {
	// Whether a space at the start of the next text goes.
	let strip = false;
	// The last text if it ends with a space, which goes if a block starts or ends next.
	let tail = 0;

	function set(n: number, value: string): void {
		if (value) {
			hast.setValue(n, value);
		} else {
			hast.detach(n);
		}
	}

	function edge(): void {
		if (tail) {
			set(tail, hast.value(tail).slice(0, -1));
		}

		tail = 0;
		strip = true;
	}

	// Recurses over elements, which `Hast` nests at most 512 deep.
	function visit(n: number, pre: boolean): void {
		if (hast.kind(n) === TEXT) {
			const value = pre ? hast.value(n) : collapseWhitespace(hast.value(n), false);
			const start = !pre && strip && value.charCodeAt(0) === SPACE ? 1 : 0;

			set(n, value.slice(start));

			if (start < value.length) {
				strip = !pre && value.charCodeAt(value.length - 1) === SPACE;
				tail = strip ? n : 0;
			}

			return;
		}

		const groups = group(hast, n);
		const block = hast.kind(n) === ROOT || (groups & BLOCK) !== 0;

		if (!block && groups & SKIPPABLE) {
			return;
		}

		if (block) {
			edge();
		} else if (groups & CONTENT) {
			tail = 0;
		}

		const before = tail;

		for (let child = hast.first(n); child; child = hast.next(child)) {
			visit(child, pre || (groups & PRE) !== 0);
		}

		if (block) {
			edge();
		} else if (groups & CONTENT || (tail === before && emptyLinkLabel(hast, n))) {
			tail = 0;
			strip = false;
		}
	}

	visit(1, false);
}
