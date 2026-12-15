import { EMPHASIS, INLINE_CODE, IMAGE, BREAK, HTML, INLINE_MATH } from '../common/kinds.ts';
import { trimShared } from '../parse/inline-delimiters.ts';
import { CLOSE_NODE, DELIMITER, LEAF, OPEN_NODE, RUN, VALUE } from '../parse/inline-scan.ts';
import { renderCodeSpan } from '../syntax/code-span.ts';
import { FootnoteRefs, renderFootnoteReference } from '../syntax/footnote.ts';
import { titleAttribute, urlHtml } from '../syntax/link.ts';
import { renderRawHtml } from '../syntax/raw-html.ts';
import { escapeHtml } from '../syntax/shared.ts';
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
	readonly budget: Budget;
	readonly notes: FootnoteRefs;
	private readonly nodes: number[] = [];
	private readonly kinds: number[] = [];

	constructor(inline: Inline, budget: Budget, options: LiteOptions | undefined) {
		this.inline = inline;
		this.syntax = inline.syntax;
		this.tagFilter = options?.tagFilter ?? false;
		this.budget = budget;
		this.notes = new FootnoteRefs(() => inline.footnotes.keys());
	}

	// Appends `text`, trimmed by `trimInline`, to `before` as HTML, the same as `renderTree` renders its nodes.
	render(before: string, text: string): string {
		const inline = this.inline;

		inline.collect(text);

		const { slotKind, from, to, value, nodeKind, closeCount, lastOpen, matchKind, matchOlder } = inline;
		const nodes = this.nodes;
		const kinds = this.kinds;
		const delimiters = inline.delimiters;
		// Inside image descriptions, which render as plain text.
		let alt = 0;
		let html = before;

		for (let slot = 0; slot < inline.slots; slot++) {
			this.budget.fit(html.length);

			if (alt === 0) {
				for (let i = closeCount[slot]; i > 0; i--) {
					html += CLOSE_TAGS[kinds.pop()! - EMPHASIS];
				}
			}

			const start = from[slot];

			switch (slotKind[slot]) {
				case RUN:
					html += text.slice(start, to[slot]);
					break;
				case VALUE:
					html += escapeHtml(value[slot]);
					break;
				case DELIMITER: {
					const id = inline.delimiterOf[slot];

					html += text.slice(start + delimiters.closeUsed[id], to[slot] - delimiters.openUsed[id]);
					break;
				}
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

					if (alt === 0) {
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
				return renderRawHtml(value, alt, this.tagFilter);
			case INLINE_MATH:
				return alt === 0 ? '<' + this.syntax![INLINE_MATH]!.html(value).join('') : escapeHtml(value);
			default:
				// FOOTNOTE_REF
				return renderFootnoteReference(this.notes, value, alt);
		}
	}

	private open(slot: number): string {
		const inline = this.inline;
		const url = urlHtml(inline.value[slot]);

		return inline.nodeKind[slot] === IMAGE
			? '<img src="' + url + '" alt="'
			: '<a href="' + url + '"' + titleAttribute(inline.extra[slot]) + '>';
	}
}
