import { GRAVE_ACCENT } from '../common/chars.ts';
import { EMPHASIS, INLINE_CODE, IMAGE, BREAK, HTML, INLINE_MATH } from '../common/kinds.ts';
import {
	closeCount,
	lastOpen,
	matchKind,
	matchOlder,
	nodeKind,
	slotFrom,
	slotKind,
	slotTo,
	trimShared,
} from '../parse/inline-delimiters.ts';
import { CLOSE_NODE, DELIMITER, LEAF, OPEN_NODE, RUN, VALUE } from '../parse/inline-scan.ts';
import { renderCodeSpan, scanCodeSpan } from '../syntax/code-span.ts';
import { FootnoteRefs, renderFootnoteReference } from '../syntax/footnote.ts';
import { titleAttribute, unsafeUrl, urlHtml } from '../syntax/link.ts';
import { htmlText, renderHtml } from '../syntax/raw-html.ts';
import { escapeHtml, matchEnd, skipSpace } from '../syntax/shared.ts';
import type { Budget } from '../common/budget.ts';
import type { SyntaxHooks } from '../common/syntax.ts';
import type { LiteOptions } from '../lite.ts';
import type { Inline } from '../parse/inline.ts';

// Separate from `Inline`, so that entries without HTML output don't load it.

const BR = '<br />\n';

export const OPEN_TAGS: string[] = ['<em>', '<strong>', '<del>'];
export const CLOSE_TAGS: string[] = ['</em>', '</strong>', '</del>'];

export class InlineRenderer {
	private readonly inline: Inline;
	readonly syntax: SyntaxHooks | undefined;
	readonly tagFilter: boolean;
	readonly dangerous: boolean;
	readonly budget: Budget;
	readonly notes: FootnoteRefs;
	private readonly nodes: number[] = [];
	private readonly kinds: number[] = [];

	constructor(inline: Inline, budget: Budget, options: LiteOptions | undefined) {
		this.inline = inline;
		this.syntax = inline.syntax;
		this.tagFilter = options?.tagFilter ?? false;
		this.dangerous = options?.allowDangerousHtml === true;
		this.budget = budget;
		this.notes = new FootnoteRefs(() => inline.footnotes.keys());
	}

	// Appends `text`, trimmed by `trimInline`, to `before` as HTML, the same as `renderTree` renders its nodes.
	render(before: string, text: string): string {
		const { special, scan } = this.inline;
		let html = before;
		let begin = skipSpace(text, 0);

		// Code spans can't contain other inline syntax. Until the first other construct, nothing can enclose them.
		scan.reset();

		let next = matchEnd(special, text, begin);

		while (next > 0 && text.charCodeAt(next - 1) === GRAVE_ACCENT) {
			const i = next - 1;
			const end = scanCodeSpan(scan, text, i);

			if (scan.code === undefined) {
				break;
			}

			this.budget.fit(html.length);
			html += text.slice(begin, i) + renderCodeSpan(scan.code, 0);
			begin = end;
			next = matchEnd(special, text, begin);
		}

		if (next < 0) {
			return html + text.slice(begin);
		}

		this.inline.collect(text, begin, next);

		return this.renderSlots(html, text);
	}

	private renderSlots(before: string, text: string): string {
		let html = before;
		const inline = this.inline;
		const { value } = inline;
		const nodes = this.nodes;
		const kinds = this.kinds;
		// Inside image descriptions, which render as plain text.
		let alt = 0;

		for (let slot = 0; slot < inline.slots; slot++) {
			this.budget.fit(html.length);

			if (alt === 0) {
				for (let i = closeCount[slot]; i > 0; i--) {
					html += CLOSE_TAGS[kinds.pop()! - EMPHASIS];
				}
			}

			switch (slotKind[slot]) {
				case RUN:
				case DELIMITER:
					html += text.slice(slotFrom[slot], slotTo[slot]);
					break;
				case VALUE:
					html += escapeHtml(value[slot]);
					break;
				case LEAF:
					html += this.leaf(nodeKind[slot], value[slot], alt);
					break;
				case OPEN_NODE:
					nodes.push(slot);

					if (alt === 0) {
						html += this.open(slot);
					}

					if (nodeKind[slot] === IMAGE) {
						alt++;
					}

					break;
				case CLOSE_NODE: {
					const open = nodes.pop()!;
					const image = nodeKind[open] === IMAGE;

					if (image) {
						alt--;
					}

					if (alt === 0 && !unsafeUrl(inline.value[open])) {
						html += image ? '"' + titleAttribute(inline.extra[open]) + ' />' : '</a>';
					}

					break;
				}
			}

			if (alt === 0) {
				for (let m = lastOpen[slot]; m !== 0; m = matchOlder[m]) {
					kinds.push(matchKind[m]);
					html += OPEN_TAGS[matchKind[m] - EMPHASIS];
				}
			}
		}

		trimShared();

		return html;
	}

	private leaf(kind: number, value: string, alt: number): string {
		switch (kind) {
			case BREAK:
				return alt === 0 ? BR : ' ';
			case INLINE_CODE:
				return renderCodeSpan(value, alt);
			case HTML:
				return alt === 0
					? renderHtml(this, value, false)
					: escapeHtml(this.dangerous ? value : htmlText(value));
			case INLINE_MATH:
				return alt === 0 ? '<' + this.syntax![INLINE_MATH]!.html(value).join('') : escapeHtml(value);
			default:
				// FOOTNOTE_REF
				return renderFootnoteReference(this.notes, value, alt);
		}
	}

	// Links and images with unsafe URLs render as their text.
	private open(slot: number): string {
		const inline = this.inline;

		if (unsafeUrl(inline.value[slot])) {
			return '';
		}

		const url = urlHtml(inline.value[slot]);

		return nodeKind[slot] === IMAGE
			? '<img src="' + url + '" alt="'
			: '<a href="' + url + '"' + titleAttribute(inline.extra[slot]) + '>';
	}
}
