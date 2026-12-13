// A parsed document as HTML → Markdown reads it: the hast that rehype-parse makes, with element ends as
// hast-util-from-parse5 sets them.

import {
	APOSTROPHE,
	LEFT_PARENTHESIS,
	QUOTATION_MARK,
	REVERSE_SOLIDUS,
	RIGHT_PARENTHESIS,
	SEMICOLON,
} from '../common/chars.ts';

// A root is a document or a document fragment.
export const ROOT = 1;
export const ELEMENT = 2;
export const TEXT = 3;

const KIND_MASK = 3;
// Element flag, after the kind: closed by its own end tag.
const END_TAG = 4;

// Source offsets are -1 for nodes without a position.
const INFO = 0;
const PARENT = 1;
const FIRST = 2;
const LAST = 3;
const PREV = 4;
const NEXT = 5;
const START = 6;
const END = 7;
const ATTRS = 8;
const ATTR_COUNT = 9;
const STRIDE = 10;
const INITIAL_NODES = 256;
// The deepest an element can be, html and body included; a deeper one throws (see `element`): converting nested
// elements copies their children at every level, so unbounded nesting would take quadratic time. Chromium's parser has
// a similar limit at 512.
const MAX_DEPTH = 512;

// The attributes the converter reads; readers keep only these.
const ATTRIBUTES = new Set([
	'align',
	'alt',
	'aria-label',
	'checked',
	'class',
	'colspan',
	'data-mdast',
	'disabled',
	'hidden',
	'href',
	'label',
	'lang',
	'multiple',
	'open',
	'poster',
	'rowspan',
	'selected',
	'size',
	'src',
	'start',
	'style',
	'title',
	'type',
	'value',
]);

// Groups of tag names, as bits, so one map lookup answers every group test.
// hast-util-minify-whitespace: blocks, content (embedded elements and form controls) and skippable elements.
export const BLOCK = 1;
export const CONTENT = 2;
export const SKIPPABLE = 4;

// In code: elements on lines of their own, those that hold rows or cells, and those that are left out, unless `open` as a dialog can be.
export const LINE = 8;
export const TABLE_PART = 16;
export const NOT_RENDERED = 32;

// Elements that keep white space.
export const PRE = 64;

const GROUPS = /* @__PURE__ */ (() => {
	const table = new Map<string, number>();

	for (const [names, bits] of [
		[
			'address article aside blockquote body br caption center col colgroup dd dialog dir div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html legend li listing main menu nav ol optgroup option p plaintext pre section summary table tbody td tfoot th thead tr ul xmp',
			BLOCK,
		],
		['audio button canvas embed iframe img input math object picture select svg textarea video', CONTENT],
		[
			'area base basefont dialog datalist head link meta noembed noframes param script source style template track title',
			SKIPPABLE,
		],
		[
			'address article aside blockquote body caption center dd dir dl dt div figure figcaption footer form h1 h2 h3 h4 h5 h6 header hgroup hr html legend li listing main menu nav ol p plaintext pre section tr ul xmp',
			LINE,
		],
		['table tbody tfoot thead tr', TABLE_PART],
		['datalist dialog head noembed noframes noscript rp script style template title', NOT_RENDERED],
		['listing plaintext pre script style textarea xmp', PRE],
	] as const) {
		for (const name of names.split(' ')) {
			table.set(name, (table.get(name) ?? 0) | bits);
		}
	}

	return table;
})();

/**
 * A parsed document read as hast, in one typed array, filled by a reader (parse5 or the DOM) in document order, so
 * node ids follow document order. Node 0 is the null node. Elements keep their tag name, text its
 * value; template contents are left out, as hast keeps them apart from the tree.
 */
export class Hast {
	data: Int32Array<ArrayBuffer> = new Int32Array(INITIAL_NODES * STRIDE);
	// Per node: an element's tag name or a text's value.
	values: string[] = [''];
	attrNames: string[] = [];
	attrValues: string[] = [];
	size = 1;
	// Whether any node has a position, which gives the root one as in hast-util-from-parse5.
	located = false;
	private current = 0;
	private depth = 0;

	// Building, in document order: nodes are added as the last child of the entered node.

	add(kind: number, value: string, start: number, end: number): number {
		const n = this.size++;
		const at = n * STRIDE;

		if (at === this.data.length) {
			const grown = new Int32Array(at * 2);

			grown.set(this.data);
			this.data = grown;
		}

		// The other fields of a new node are still 0.
		const data = this.data;

		data[at + INFO] = kind;
		data[at + START] = start;
		data[at + END] = end;
		data[at + ATTRS] = this.attrNames.length;

		if (this.current) {
			data[at + PARENT] = this.current;
			this.join(this.current, this.last(this.current), n);
			this.join(this.current, n, 0);
		}

		this.values[n] = value;

		if (start >= 0) {
			this.located = true;
		}

		return n;
	}

	element(tag: string, start: number, end: number, endTag: boolean): number {
		if (this.depth === MAX_DEPTH) {
			throw new RangeError('picomark: the HTML is nested too deeply to convert');
		}

		return this.add(ELEMENT | (endTag ? END_TAG : 0), tag, start, end);
	}

	// An attribute of the element added last, kept if the converter reads it.
	addAttribute(name: string, value: string): void {
		if (!ATTRIBUTES.has(name)) {
			return;
		}

		this.attrNames.push(name);
		// Input types match in any case.
		this.attrValues.push(name === 'type' ? value.toLowerCase() : value);
		this.data[(this.size - 1) * STRIDE + ATTR_COUNT]++;
	}

	enter(n: number): void {
		if (this.kind(n) === ELEMENT) {
			this.depth++;
		}

		this.current = n;
	}

	private join(parent: number, prev: number, next: number): void {
		const data = this.data;

		data[prev ? prev * STRIDE + NEXT : parent * STRIDE + FIRST] = next;
		data[next ? next * STRIDE + PREV : parent * STRIDE + LAST] = prev;
	}

	// Leaves the entered element. One without an end tag ends where its last child ends (hast-util-from-parse5).
	exit(): void {
		const data = this.data;
		const at = this.current * STRIDE;
		const last = data[at + LAST];

		if (!(data[at + INFO] & END_TAG) && data[at + START] >= 0 && last && this.start(last) >= 0) {
			data[at + END] = this.end(last);
		}

		this.depth--;
		this.current = data[at + PARENT];
	}

	kind(n: number): number {
		return this.data[n * STRIDE + INFO] & KIND_MASK;
	}
	is(n: number, tag: string): boolean {
		return this.values[n] === tag && this.kind(n) === ELEMENT;
	}
	tag(n: number): string {
		return this.values[n];
	}
	value(n: number): string {
		return this.values[n];
	}
	parent(n: number): number {
		return this.data[n * STRIDE + PARENT];
	}
	first(n: number): number {
		return this.data[n * STRIDE + FIRST];
	}
	last(n: number): number {
		return this.data[n * STRIDE + LAST];
	}
	prev(n: number): number {
		return this.data[n * STRIDE + PREV];
	}
	next(n: number): number {
		return this.data[n * STRIDE + NEXT];
	}
	start(n: number): number {
		return this.data[n * STRIDE + START];
	}
	end(n: number): number {
		return this.data[n * STRIDE + END];
	}
	following(n: number, root: number, enter: boolean): number {
		if (enter && this.first(n)) {
			return this.first(n);
		}

		for (let node = n; node !== root; node = this.parent(node)) {
			if (this.next(node)) {
				return this.next(node);
			}
		}

		return 0;
	}

	attribute(n: number, name: string): string | undefined {
		const at = n * STRIDE;
		const first = this.data[at + ATTRS];
		const end = first + this.data[at + ATTR_COUNT];

		for (let a = first; a < end; a++) {
			if (this.attrNames[a] === name) {
				return this.attrValues[a];
			}
		}

		return undefined;
	}

	setValue(n: number, value: string): void {
		this.values[n] = value;
	}

	// Its own links stay.
	detach(n: number): void {
		this.join(this.parent(n), this.prev(n), this.next(n));
	}
}

// space-separated-tokens' `parse`.
export function spaceSeparated(value: string): string[] {
	const input = value.trim();

	return input ? input.split(/[ \t\n\r\f]+/) : [];
}

// The value of the last declaration of CSS `property` in element `n`'s `style`, lowercased and without `!important`,
// or ''.
export function styleValue(hast: Hast, n: number, property: string): string {
	const style = hast.attribute(n, 'style');
	let result = '';

	// Most elements have no `style`, or not with `property`, and this runs for each one.
	if (!style?.toLowerCase().includes(property)) {
		return result;
	}

	for (const declaration of declarations(style)) {
		const colon = declaration.indexOf(':');

		if (colon > 0 && declaration.slice(0, colon).trim().toLowerCase() === property) {
			result = declaration
				.slice(colon + 1)
				.replace(/!\s*important\s*$/i, '')
				.trim()
				.toLowerCase();
		}
	}

	return result;
}

// Splits on `;` outside strings and parentheses, so `content: 'a;display:none;b'` doesn't hide the element.
function declarations(style: string): string[] {
	const result: string[] = [];
	let start = 0;
	let quote = 0;
	let depth = 0;

	for (let i = 0; i < style.length; i++) {
		const code = style.charCodeAt(i);

		if (quote) {
			if (code === REVERSE_SOLIDUS) {
				i++;
			} else if (code === quote) {
				quote = 0;
			}
		} else if (code === QUOTATION_MARK || code === APOSTROPHE) {
			quote = code;
		} else if (code === LEFT_PARENTHESIS) {
			depth++;
		} else if (code === RIGHT_PARENTHESIS && depth > 0) {
			depth--;
		} else if (code === SEMICOLON && depth === 0) {
			result.push(style.slice(start, i));
			start = i + 1;
		}
	}

	result.push(style.slice(start));

	return result;
}

export function hidden(hast: Hast, n: number): boolean {
	return hast.attribute(n, 'hidden') !== undefined || styleValue(hast, n, 'display') === 'none';
}

export function group(hast: Hast, n: number): number {
	return GROUPS.get(hast.tag(n)) ?? 0;
}
