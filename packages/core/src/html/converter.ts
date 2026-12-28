// Derived from hast-util-to-mdast 10.1.4 (MIT, © Titus Wormer, Seth Vincent); see LICENSE.
// Handlers keep hast-util-to-mdast's order of side effects (`base`, tables).

import { DIGIT_ZERO } from '../common/chars.ts';
import { normalizeUri } from '../syntax/link.ts';
import { isLineEnding } from '../syntax/shared.ts';
import {
	BREAK,
	CELL,
	CODE,
	DELETE,
	EMPHASIS,
	HEADING,
	IMAGE,
	INLINE_CODE,
	LINK,
	PARAGRAPH,
	QUOTE,
	ROOT,
	ROW,
	RULE,
	STRONG,
	TABLE,
	TEXT,
	codeFlags,
} from '../tree/arena.ts';
import { textContent } from '../tree/mdast.ts';
import { cleanup, collapseText } from './cleanup.ts';
import { input, select, textarea } from './forms.ts';
import { ELEMENT, ROOT as HAST_ROOT, TEXT as HAST_TEXT, hidden, spaceSeparated, styleValue } from './hast.ts';
import { dl, list, listItem } from './lists.ts';
import { table } from './table.ts';
import { VISIBLE, collapse, emptyLinkLabel, toText } from './text.ts';
import { EDGE, append, childList, dropSurroundingBreaks, hasFlow, pushAll, specificContent, wrap } from './wrap.ts';
import type { Kind, Tree } from '../tree/arena.ts';
import type { Hast } from './hast.ts';

// `inFlow` is true right inside another flow element.
type Handler = (state: Converter, n: number, inFlow: boolean) => void;

// Other elements convert to their children.
const HANDLER_GROUPS: [string, Handler][] = [
	[
		'applet area basefont bgsound col colgroup datalist dialog embed frame frameset keygen link math menu meta noembed noframes optgroup option param script source style svg template title track',
		() => {},
	],
	[
		'address article aside body caption center div fieldset figcaption figure form footer header hgroup html legend main multicol nav picture section',
		(state, n, inFlow) => state.flow(n, inFlow),
	],
	['a', (state, n) => state.a(n)],
	['audio video', (state, n) => state.media(n)],
	['b strong', (state, n) => state.bold(n)],
	['base', (state, n) => state.setBase(n)],
	['blockquote', (state, n) => state.parent(QUOTE, n, wrap(state.tree, state.children(n)))],
	['br', (state, n) => state.leaf(BREAK, n)],
	['code kbd samp tt var', (state, n) => state.leaf(INLINE_CODE, n, toText(state.hast, n))],
	['dir ol ul', list],
	['dl', dl],
	['dt dd li', listItem],
	['del s strike', (state, n) => state.parent(DELETE, n, state.children(n))],
	['em i mark u', (state, n) => state.parent(EMPHASIS, n, state.children(n))],
	['h1 h2 h3 h4 h5 h6', (state, n) => state.heading(n)],
	['hr', (state, n) => state.leaf(RULE, n)],
	['iframe', (state, n) => state.iframe(n)],
	['img image', (state, n) => state.img(n)],
	['input', input],
	['listing plaintext pre xmp', (state, n) => state.code(n)],
	['p summary', (state, n) => state.paragraph(n)],
	['q', (state, n) => state.q(n)],
	['select', select],
	['table', (state, n) => state.table(n)],
	['td th', (state, n) => state.tableNode(CELL, n)],
	['textarea', textarea],
	['tr', (state, n) => state.tableNode(ROW, n)],
	['wbr', (state, n) => state.leaf(TEXT, n, '\u200B')],
];

const HANDLERS = /* @__PURE__ */ (() => {
	const handlers = new Map<string, Handler>();

	for (const [names, handler] of HANDLER_GROUPS) {
		for (const name of names.split(' ')) {
			handlers.set(name, handler);
		}
	}

	return handlers;
})();

export class Converter {
	readonly hast: Hast;
	readonly tree: Tree;
	// Converted nodes that their parent hasn't taken yet.
	readonly out: number[] = [];
	// The leading checkbox of the list item being converted, which its content leaves out.
	checkbox = 0;
	// The elements that rows and cells come from.
	readonly elements: Map<number, number> = new Map();
	// The URL of the first `base`: undefined before it, empty if it isn't an http or https one.
	#base: string | undefined;
	#inLink = false;
	// How many texts, codes and images that show something were made.
	#shown = 0;
	#links = 0;
	#tables = 0;

	constructor(hast: Hast, tree: Tree) {
		this.hast = hast;
		this.tree = tree;
	}

	root(): number {
		const hast = this.hast;
		// rehype-remark's `document: true`; a node other than a root comes out as hast-util-to-mdast makes it.
		const children = hast.kind(1) === HAST_ROOT ? wrap(this.tree, this.children(1)) : this.nodes([1]);

		// hast-util-from-parse5 gives the root a position once any node has one.
		const located = hast.located;
		const root = this.tree.makeNode(ROOT, 0, located ? 0 : -1, located ? this.tree.source.length : -1);

		append(this.tree, root, children);
		cleanup(this.tree, root);
		collapseText(this.tree, root);

		return root;
	}

	// Conversion recurses over elements, which `Hast` nests at most 512 deep.

	children(n: number, inFlow = false): number[] {
		return this.nodes(childList(this.hast, n), inFlow);
	}

	nodes(nodes: number[], inFlow = false): number[] {
		const base = this.out.length;

		for (const node of nodes) {
			this.#visit(node, inFlow);
		}

		return this.out.splice(base);
	}

	#visit(n: number, inFlow = false): void {
		const hast = this.hast;
		const kind = hast.kind(n);

		if (kind === HAST_TEXT) {
			this.leaf(TEXT, n, hast.value(n));
		} else if (
			kind === ELEMENT &&
			n !== this.checkbox &&
			hast.attribute(n, 'data-mdast') !== 'ignore' &&
			!hidden(hast, n)
		) {
			const handler = HANDLERS.get(hast.tag(n));

			if (handler) {
				handler(this, n, inFlow);
			} else {
				this.#contents(n);
			}
		}
	}

	// The nodes stay on `out` for the element around `n`, as taking them would copy them at every level.
	#contents(n: number): void {
		for (let child = this.hast.first(n); child; child = this.hast.next(child)) {
			this.#visit(child);
		}
	}

	bold(n: number): void {
		// Google Docs puts everything it copies in a `<b style="font-weight:normal">`.
		if (/^(?:normal|400)$/.test(styleValue(this.hast, n, 'font-weight'))) {
			this.#contents(n);
		} else {
			this.parent(STRONG, n, this.children(n));
		}
	}

	setBase(n: number): void {
		if (this.#base !== undefined) {
			return;
		}

		// Unlike hast-util-to-mdast, which throws on a relative base, only an absolute http or https one applies: a
		// `javascript:` base would turn every relative link into a script.
		const base = URL.parse(this.hast.attribute(n, 'href') ?? '');

		this.#base = base?.protocol === 'http:' || base?.protocol === 'https:' ? base.href : '';
	}

	// In another flow element, whose `wrap` groups the content, an edge on each side keeps it apart from the text around it.
	flow(n: number, inFlow: boolean): void {
		const out = this.out;

		if (!inFlow) {
			return pushAll(out, wrap(this.tree, this.children(n, true)));
		}

		const before = out.length;

		out.push(EDGE);

		for (let child = this.hast.first(n); child; child = this.hast.next(child)) {
			this.#visit(child, true);
		}

		if (out.length === before + 1) {
			out.pop();
		} else {
			out.push(EDGE);
		}
	}

	heading(n: number): void {
		const depth = this.hast.tag(n).charCodeAt(1) - DIGIT_ZERO;

		this.parent(HEADING, n, dropSurroundingBreaks(this.tree, this.children(n)), depth);
	}

	paragraph(n: number): void {
		const content = dropSurroundingBreaks(this.tree, this.children(n));

		if (content.length) {
			this.parent(PARAGRAPH, n, content);
		}
	}

	tableNode(kind: Kind, n: number): void {
		const children = this.children(n);

		// The browser can pass a row without its table, whose content no parser put in cells.
		this.elements.set(
			this.parent(kind, n, kind === ROW ? specificContent(this.tree, children, CELL) : children),
			n,
		);
	}

	table(n: number): void {
		const hast = this.hast;
		const tree = this.tree;
		const parts = childList(hast, n);

		pushAll(this.out, this.nodes(parts.filter((part) => hast.is(part, 'caption'))));

		const tables = ++this.#tables;
		const children = this.nodes(parts.filter((part) => !hast.is(part, 'caption')));

		// Unlike in hast-util-to-mdast, a table for layout, such as one with a table in it, gives way to its content.
		if (this.#tables !== tables || /^(?:none|presentation)$/i.test(hast.attribute(n, 'role') ?? '')) {
			for (const row of specificContent(tree, children, ROW)) {
				for (const cell of specificContent(tree, childList(tree, row), CELL)) {
					pushAll(this.out, wrap(tree, childList(tree, cell)));
				}
			}

			return;
		}

		table(this, n, children);
	}

	a(n: number): void {
		// Unlike in hast-util-to-mdast, an anchor without `href` (`<a name>`) is no link: `[a]()` would link to the page.
		if (this.hast.attribute(n, 'href') === undefined) {
			return pushAll(this.out, this.children(n));
		}

		const shown = this.#shown;
		const inLink = this.#inLink;

		this.#inLink = true;

		const children = this.children(n);

		this.#inLink = inLink;

		// After the children, as a `base` among them counts (hast-util-to-mdast resolves last).
		const url = this.#resolve(this.hast.attribute(n, 'href'));

		this.#link(n, children, url, shown, [emptyLinkLabel(this.hast, n)]);
	}

	iframe(n: number): void {
		const source = this.hast.attribute(n, 'src') || '';
		const url = this.#resolve(source);

		if (source && webUrl(url)) {
			this.#link(n, [], url, this.#shown, [this.hast.attribute(n, 'title'), this.#inLink ? undefined : source]);
		}
	}

	media(n: number): void {
		const hast = this.hast;
		const tree = this.tree;
		const shown = this.#shown;
		const links = this.#links;
		let nodes = this.children(n);

		if (this.#links !== links || nodes.some((node) => hasFlow(tree, node))) {
			return pushAll(this.out, nodes);
		}

		const sources = childList(hast, n).filter((child) => hast.is(child, 'source'));
		const source = [n, ...sources].map((element) => hast.attribute(element, 'src')).find(Boolean) ?? '';
		const poster = hast.tag(n) === 'video' ? hast.attribute(n, 'poster') || '' : '';

		if (poster) {
			const alt = nodes.map((node) => textContent(tree, node)).join('');

			nodes = [this.#image(this.#resolve(poster), null, alt, n)];
		}

		const url = this.#resolve(source);

		// Unlike in hast-util-to-mdast, only http, https and relative URLs get a link: media never run a `javascript:` one.
		if (!source || !webUrl(url)) {
			return pushAll(this.out, nodes);
		}

		this.#link(n, nodes, url, shown, this.#inLink ? [] : [hast.attribute(n, 'title'), source]);
	}

	code(n: number): void {
		const hast = this.hast;
		const pre = hast.tag(n) === 'pre';
		// hast-util-to-mdast only reads `language-x` classes on the `code`. Highlighters and GitHub also write the language
		// in the other places read here. Only the first word of an attribute counts, as the rest would become meta.
		const elements = pre ? [...childList(hast, n).filter((child) => hast.is(child, 'code')), n] : [];
		const classes = elements.flatMap((element) => spaceSeparated(hast.attribute(element, 'class') ?? ''));
		const name = classes.find((value) => value.startsWith('language-') || value.startsWith('lang-'));
		const attribute = elements
			.flatMap((element) => [hast.attribute(element, 'data-language'), hast.attribute(element, 'data-lang')])
			.find(Boolean);
		const lang =
			name?.slice(name.indexOf('-') + 1) ||
			spaceSeparated(attribute || (pre && hast.attribute(n, 'lang')) || '')[0] ||
			null;
		const value = trimTrailingLines(toText(hast, n));

		this.out.push(this.make(CODE, codeFlags(value), value, lang, n));
	}

	q(n: number): void {
		const contents = this.children(n);
		const tree = this.tree;
		const head = contents[0];
		const tail = contents[contents.length - 1];

		if (head && tree.kind(head) === TEXT) {
			tree.setValue(head, '"' + tree.value(head));
		} else {
			contents.unshift(this.text('"'));
		}

		if (tail && tree.kind(tail) === TEXT) {
			tree.setValue(tail, tree.value(tail) + '"');
		} else {
			contents.push(this.text('"'));
		}

		pushAll(this.out, contents);
	}

	make(kind: Kind, flags: number, value: string, extra: string | null, from: number): number {
		const start = this.hast.start(from);

		if (kind === IMAGE || (kind !== TABLE && VISIBLE.test(value))) {
			this.#shown++;
		}

		return this.tree.make(kind, flags, value, extra, null, start, start < 0 ? -1 : this.hast.end(from));
	}

	leaf(kind: Kind, n: number, value = ''): void {
		this.out.push(this.make(kind, 0, value, null, n));
	}

	parent(kind: Kind, n: number, children: number[], flags = 0): number {
		const node = this.make(kind, flags, '', null, n);

		append(this.tree, node, children);
		this.out.push(node);

		return node;
	}

	// Adds a link with the position of the HTML node `n` and these children to `out`. If nothing was shown since `shown`,
	// it gets the first visible label as its text, or is left out without one, and the children go after it.
	#link(n: number, children: number[], url: string, shown: number, labels: (string | undefined)[]): void {
		const empty = this.#shown === shown;
		const label = empty && labels.map(collapse).find((text) => VISIBLE.test(text));
		const title = collapse(this.hast.attribute(n, 'title')) || null;

		if (label !== undefined) {
			this.#links++;

			// Unlike hast-util-to-mdast, the URL is encoded as `markdownToHtml` encodes it, so the Markdown doesn't
			// change on the next round trip (`/a b` would become `/a%20b`).
			const node = this.make(LINK, 0, normalizeUri(url), label === title ? null : title, n);

			append(this.tree, node, label ? [this.text(label)] : children);
			this.out.push(node);
		}

		if (empty) {
			pushAll(this.out, children);
		}
	}

	text(value: string): number {
		this.#shown++;

		return this.tree.make(TEXT, 0, value);
	}

	#image(url: string, title: string | null, alt: string, from: number): number {
		// Encoded as in `link`.
		const image = this.make(IMAGE, 0, normalizeUri(url), title, from);

		if (alt) {
			this.tree.append(image, this.text(alt));
		}

		return image;
	}

	img(n: number): void {
		const alt = collapse(this.hast.attribute(n, 'alt'));
		const url = this.#resolve(this.hast.attribute(n, 'src'));

		if (!url) {
			return this.leaf(TEXT, n, alt);
		}

		this.out.push(this.#image(url, collapse(this.hast.attribute(n, 'title')) || null, alt, n));
	}

	#resolve(url: string | undefined): string {
		if (!url) {
			return '';
		}

		if (!this.#base) {
			return url;
		}

		// Parsing against a base takes as long as the base, even where the result is dropped.
		this.tree.budget.spend(this.#base.length);

		return URL.parse(url, this.#base)?.href ?? url;
	}
}

// Whether a URL is an http, https or relative one.
function webUrl(url: string): boolean {
	return /^https?:$/.test(URL.parse(url, 'http://a')?.protocol ?? '');
}

function trimTrailingLines(value: string): string {
	let end = value.length;

	while (end > 0 && isLineEnding(value.charCodeAt(end - 1))) {
		end--;
	}

	return value.slice(0, end);
}
