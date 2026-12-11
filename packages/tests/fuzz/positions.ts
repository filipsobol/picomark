// The oracle of the `positions` fuzzer: every mdast position must agree with the source. Offsets are in bounds, lines
// and columns match the offsets, children are inside their parent and in order, and each line of a literal's value is
// on its own line of the source slice, in order. That holds for code, inline code, raw HTML and frontmatter, whose
// values parsing keeps as written apart from indentation and line endings, and for text without escapes or character
// references.

import type { MdastNode, Position } from '@picomark/node';

const LITERALS = new Set(['text', 'inlineCode', 'code', 'html', 'yaml', 'toml']);
const FENCE = /^ {0,3}(?:```|~~~)/;

/** Returns what's wrong with the positions of `tree`, the mdast of `input`, or undefined. */
export function checkPositions(input: string, tree: MdastNode): string | undefined {
	// Offsets count from after a byte order mark, which parsing drops.
	const source = input.startsWith('\uFEFF') ? input.slice(1) : input;
	const lineStarts = [0, ...[...source.matchAll(/\r\n?|\n/g)].map((match) => match.index + match[0].length)];
	const stack: [MdastNode, Position | undefined][] = [[tree, undefined]];

	while (stack.length) {
		const [node, outer] = stack.pop()!;
		const { type, position } = node;
		const children = node.children ?? [];

		for (const child of children.toReversed()) {
			stack.push([child, position ?? outer]);
		}

		// remark gives no position to links that it finds in text after parsing, nor to the text around them.
		if (!position) {
			continue;
		}

		const start = position.start.offset!;
		const end = position.end.offset!;

		if (!(0 <= start && start <= end && end <= source.length)) {
			return `bounds ${type} ${start}-${end}`;
		}

		for (const point of [position.start, position.end]) {
			const line = lineStarts.findLastIndex((lineStart) => lineStart <= point.offset!) + 1;
			const column = point.offset! - lineStarts[line - 1] + 1;

			if (point.line !== line || point.column !== column) {
				return `point ${type} ${JSON.stringify(point)}`;
			}
		}

		if (outer && (start < outer.start.offset! || end > outer.end.offset!)) {
			return `outside ${type}`;
		}

		let previous: MdastNode | undefined;

		for (const child of children) {
			if (!child.position) {
				continue;
			}

			if (previous && previous.position!.end.offset! > child.position.start.offset!) {
				return `order ${previous.type} ${child.type}`;
			}

			previous = child;
		}

		// Parsing turns NUL into U+FFFD.
		const slice = source.slice(start, end).replaceAll('\0', '\uFFFD');

		if (!LITERALS.has(type) || (type === 'text' && /[\\&]/.test(slice))) {
			continue;
		}

		// GFM table cells unescape `\|`, also in inline code and raw HTML.
		if ((type === 'inlineCode' || type === 'html') && slice.includes('\\|')) {
			continue;
		}

		// The value of fenced code and frontmatter starts on the line after the opening fence.
		const fenced = type === 'yaml' || type === 'toml' || (type === 'code' && FENCE.test(slice));
		const body = fenced ? slice.replace(/^[^\r\n]*(?:\r\n?|\n|$)/, '') : slice;
		const problem = checkLines(String(node.value), body);

		if (problem) {
			return `slice ${type} ${problem}`;
		}
	}

	return undefined;
}

// Unless each line of a value is in the source slice, each after the line of the one before, says so. The first line
// can start on a later line of the slice, as in inline code. Values write every line ending as `\n`.
function checkLines(value: string, slice: string): string | undefined {
	const ending = /\r\n?|\n/g;
	const problem = () => `${JSON.stringify(value)} not in ${JSON.stringify(slice)}`;
	let at = 0;

	for (const [i, line] of value.split('\n').entries()) {
		// The previous line ended before the next line ending, so this one starts after it.
		if (i > 0) {
			ending.lastIndex = at;

			if (!ending.exec(slice)) {
				return problem();
			}

			at = ending.lastIndex;
		}

		// A tab that a container's indentation partly used becomes spaces.
		const part = slice.includes('\t') ? line.replace(/^ +/, '') : line;
		const found = slice.indexOf(part, at);

		ending.lastIndex = i > 0 ? at : found;

		if (found === -1 || found + part.length > (ending.exec(slice)?.index ?? slice.length)) {
			return problem();
		}

		at = found + part.length;
	}

	return undefined;
}
