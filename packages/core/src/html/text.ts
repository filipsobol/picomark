import { LINE, NOT_RENDERED, SKIPPABLE, TABLE_PART, TEXT, group, hidden } from './hast.ts';
import type { Hast } from './hast.ts';

// Runs of HTML white space, except single spaces, which stay as they are: most text then needs no new string.
const WHITESPACE_RUN = /[\t-\r ]{2,}|[\t\n\v\f\r]/g;

export function whitespace(value: string): boolean {
	return !/[^\t\n\f\r ]/.test(value);
}

export function collapseWhitespace(value: string): string {
	return value.replace(WHITESPACE_RUN, ' ');
}

// collapse-white-space with `{style: 'html', trim: true}`.
export function collapse(value = ''): string {
	return collapseWhitespace(value).replaceAll(/^ | $/g, '');
}

// More than white space and zero-width characters.
export const VISIBLE: RegExp = /[^\s\p{DI}]/u;

// The text that element `n` gets if it's a link without visible content: none if it leads nowhere or to the same page.
export function emptyLinkLabel(hast: Hast, n: number): string | undefined {
	if (!hast.is(n, 'a') || /^\s*(?:#|$)/.test(hast.attribute(n, 'href') ?? '')) {
		return undefined;
	}

	return ['aria-label', 'title'].map((name) => collapse(hast.attribute(n, name))).find((text) => VISIBLE.test(text));
}

/**
 * The text of code and form fields, after `minifyWhitespace`: blocks and table rows go on lines of their own, also empty
 * rows, and a tab separates a row's cells. Recursion is bounded by the nesting limit of `Hast`.
 */
export function toText(hast: Hast, n: number): string {
	let result = '';
	// What goes before the next text: a line ending less if the text before it ends a line, or tabs instead.
	let lines = 0;
	let tabs = 0;
	let lineStart = true;

	function write(value: string): void {
		const breaks = lineStart ? lines - 1 : lines;

		result += (tabs ? '\t'.repeat(tabs) : '\n'.repeat(Math.max(0, breaks))) + value;
		lineStart = value.endsWith('\n');
		lines = 0;
		tabs = 0;
	}

	function visit(parent: number): void {
		const start = result.length;

		for (let child = hast.first(parent); child; child = hast.next(child)) {
			const value = hast.value(child);

			if (hast.kind(child) === TEXT) {
				// White space around rows and cells isn't rendered.
				if (value && !(group(hast, parent) & TABLE_PART && whitespace(value))) {
					write(value);
				}
			} else if (
				!hidden(hast, child) &&
				(!(group(hast, child) & (SKIPPABLE | NOT_RENDERED)) || hast.attribute(child, 'open') !== undefined)
			) {
				element(child, start);
			}
		}
	}

	// `start`: where the content of the element around `child` starts.
	function element(child: number, start: number): void {
		const line = group(hast, child) & LINE;
		const before = result.length;

		if (line) {
			lines = Math.max(lines, 1);
		} else if ((hast.is(child, 'td') || hast.is(child, 'th')) && before > start) {
			tabs++;
		} else if (hast.is(child, 'br')) {
			write('\n');
		}

		visit(child);

		if (line) {
			lines = Math.max(lines, 1);
		}

		if (hast.is(child, 'tr')) {
			lines = before === result.length ? lines + 1 : 1;
			tabs = 0;
		}
	}

	visit(n);

	return result;
}
