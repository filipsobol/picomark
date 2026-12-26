import { CIRCUMFLEX_ACCENT, COLON } from '../common/chars.ts';
import { FOOTNOTE, FOOTNOTE_REF, definitionKind } from '../common/kinds.ts';
import { RUN } from '../parse/inline-scan.ts';
import { MAX_LABEL, foldCase, normalizeUri } from './link.ts';
import { escapeHtml, matchEnd } from './shared.ts';
import type { Budget } from '../common/budget.ts';
import type { Blocks } from '../parse/block.ts';
import type { Inline } from '../parse/inline.ts';
import type { HtmlRenderer } from '../render/tree.ts';

// Footnote labels fold like reference labels, so ids and matches equal remark's except for dotless `ı`.
export function footnoteKey(label: string): string {
	return foldCase(label);
}

// A label: GFM allows no whitespace in it, and brackets only after a backslash.
const LABEL = /\[\^(?:[^[\]\\ \t\r\n]|\\[[\\\]]|\\(?![[\\\]])){1,999}\]/y;

export function footnoteLabel(text: string, start: number): number {
	const end = text.charCodeAt(start + 1) === CIRCUMFLEX_ACCENT ? matchEnd(LABEL, text, start) : -1;

	return end - start - 3 <= MAX_LABEL ? end : -1;
}

export function footnoteStart(blocks: Blocks, parentDepth: number, first: number, end: number): boolean {
	const source = blocks.source;
	const labelEnd = footnoteLabel(source, first);

	if (labelEnd === -1 || labelEnd >= end || source.charCodeAt(labelEnd) !== COLON) {
		return false;
	}

	blocks.close(parentDepth);

	const footnote = blocks.push(FOOTNOTE, first);
	const key = footnoteKey(source.slice(first + 2, labelEnd - 1));

	// A footnote's text is its label, for trees.
	blocks.data.extendText(footnote, first + 2, labelEnd - 1);

	if (!blocks.footnotes.has(key)) {
		blocks.footnotes.set(key, footnote);
	}

	blocks.skipIndent();
	blocks.advance(labelEnd + 1 - first);
	// The definition eats all whitespace after the colon, so it can't start with indented code.
	blocks.scanIndent();
	blocks.skipIndent();

	return true;
}

// `start` is after the `!` at `i` of `![^label]`, if any.
export function parseFootnoteReference(inline: Inline, text: string, i: number, start: number): number {
	const stop = footnoteLabel(text, start);
	const label = stop === -1 ? '' : text.slice(start + 2, stop - 1);
	const key = footnoteKey(label);

	if (!inline.footnotes.has(key)) {
		return -1;
	}

	if (i !== start) {
		inline.slot(RUN, i, start);
	}

	// Trees keep the label; `InlineRenderer` links the key.
	inline.label[inline.leaf(FOOTNOTE_REF, start, stop, inline.tree ? '' : key)] = label;

	return stop;
}

export function renderFootnoteReference(notes: FootnoteRefs, key: string, alt: number): string {
	const link = notes.link(key);

	return alt === 0 ? '<sup>' + link + '</sup>' : '';
}

// Nothing if a plugin removed the footnote.
export function renderFootnoteReferenceNode(renderer: HtmlRenderer, n: number): string {
	const key = footnoteKey(renderer.tree.label(n)!);

	if (!renderer.document.footnotes.has(key)) {
		return '';
	}

	return renderer.open(n, '<sup>') + renderer.notes.link(key) + renderer.close(n, '</sup>');
}

export function renderFootnoteSectionNode(renderer: HtmlRenderer): string {
	const document = renderer.document;

	return renderer.notes.section(
		(key) => {
			renderer.html = '';
			renderer.children(document.footnotes.get(key)!);

			return renderer.html;
		},
		(key) => {
			const tree = renderer.tree;
			let last = tree.last(document.footnotes.get(key)!);

			while (last && definitionKind(tree.kind(last))) {
				last = tree.prev(last);
			}

			return renderer.paragraph(last);
		},
		renderer.tree.budget,
	);
}

// The ids of footnotes and their references, from labels made safe for URLs. Like remark, a footnote's id is its label,
// and its references get `id`, `id-2`, `id-3`…; unlike remark, ids never repeat: a footnote whose id another one
// already has (`%` and `%25`) gets the first free `id-2`…, and reference numbers skip ids that other footnotes or
// references have.
export class FootnoteIds {
	readonly order: string[] = [];
	readonly ids: string[] = [];
	readonly references: number[][] = [];
	private readonly numbers = new Map<string, number>();
	// The ids of all footnotes, and those with a number that are given out.
	private readonly taken: Set<string>;
	// The next number to try for each id that a footnote has. Searches resume there, so many labels with one id take
	// linear time.
	private readonly next = new Map<string, number>();

	// `defined` has the key of every footnote.
	constructor(defined: ReadonlyMap<string, unknown>) {
		this.taken = new Set(Array.from(defined.keys(), footnoteId));
	}

	add(key: string): { number: number; id: string; count: number } {
		let number = this.numbers.get(key);
		let count = 1;

		if (number === undefined) {
			const id = footnoteId(key);

			number = this.order.push(key);
			this.numbers.set(key, number);

			if (this.next.has(id)) {
				this.ids.push(id + '-' + this.suffix(id));
			} else {
				this.ids.push(id);
				this.next.set(id, 2);
			}

			this.references.push([1]);
		} else {
			count = this.suffix(this.ids[number - 1]);
			this.references[number - 1].push(count);
		}

		return { number, id: this.ids[number - 1], count };
	}

	private suffix(id: string): number {
		let number = this.next.get(id) ?? 2;

		while (this.taken.has(id + '-' + number)) {
			number++;
		}

		this.taken.add(id + '-' + number);
		this.next.set(id, number + 1);

		return number;
	}
}

function footnoteId(key: string): string {
	return normalizeUri(key.toLowerCase());
}

// The `id` attribute of the footnote with `id` from `FootnoteIds`. For HTML, `id` must be escaped.
export function noteAnchor(id: string): string {
	return 'user-content-fn-' + id;
}

// The `id` attribute of a link to the footnote with `id`. `count` is its number from `FootnoteIds`, which can skip some.
// For HTML, `id` must be escaped.
export function referenceAnchor(id: string, count: number): string {
	return 'user-content-fnref-' + id + (count > 1 ? '-' + count : '');
}

// The `aria-label` of the link from footnote `number` back to its reference `n`. Both count from 1.
export function backReferenceLabel(number: number, n: number): string {
	return 'Back to reference ' + number + (n > 1 ? '-' + n : '');
}

const FOOTNOTES_START =
	'<section data-footnotes class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2>\n<ol>\n';

export class FootnoteRefs {
	private readonly defined: ReadonlyMap<string, unknown>;
	private notes: FootnoteIds | undefined;

	constructor(defined: ReadonlyMap<string, unknown>) {
		this.defined = defined;
	}

	link(key: string): string {
		this.notes ??= new FootnoteIds(this.defined);

		const { number, id, count } = this.notes.add(key);
		const safeId = escapeHtml(id);

		return `<a href="#${noteAnchor(safeId)}" id="${referenceAnchor(safeId, count)}" data-footnote-ref aria-describedby="footnote-label">${number}</a>`;
	}

	// Matches the footnote section of remark-gfm with remark-rehype and rehype-stringify, or is empty without references.
	// `render` renders the content of a definition. Back references join its final paragraph if `inParagraph`, or follow
	// the content on their own lines.
	section(render: (key: string) => string, inParagraph: (key: string) => boolean, budget: Budget): string {
		if (this.notes === undefined) {
			return '';
		}

		const { order, ids, references } = this.notes;
		// Definitions may reference further footnotes, which extends the order while rendering.
		const contents: string[] = [];
		let size = 0;

		for (let i = 0; i < order.length; i++) {
			contents.push(render(order[i]));
			size += contents[i].length;
			budget.fit(size);
		}

		let html = FOOTNOTES_START;

		for (let i = 0; i < order.length; i++) {
			html += footnoteItem(escapeHtml(ids[i]), i, references[i], contents[i], inParagraph(order[i]));
		}

		return html + '</ol>\n</section>\n';
	}
}

function footnoteItem(id: string, i: number, numbers: number[], content: string, inParagraph: boolean): string {
	let backrefs = '';

	for (const [index, number] of numbers.entries()) {
		const n = index + 1;
		const sup = n > 1 ? `<sup>${n}</sup>` : '';

		if (n > 1) {
			backrefs += inParagraph ? ' ' : '\n \n';
		}

		backrefs += `<a href="#${referenceAnchor(id, number)}" data-footnote-backref="" aria-label="${backReferenceLabel(i + 1, n)}" class="data-footnote-backref">↩${sup}</a>`;
	}

	const body = inParagraph
		? content.slice(0, -'</p>\n'.length) + ' ' + backrefs + '</p>\n'
		: content + backrefs + '\n';

	return '<li id="' + noteAnchor(id) + '">\n' + body + '</li>\n';
}
