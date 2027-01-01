import {
	ASTERISK,
	CIRCUMFLEX_ACCENT,
	GRAVE_ACCENT,
	GREATER_THAN_SIGN,
	LEFT_SQUARE_BRACKET,
	LESS_THAN_SIGN,
	LOW_LINE,
	QUOTATION_MARK,
	RIGHT_SQUARE_BRACKET,
} from '../common/chars.ts';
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
import {
	CLOSE,
	CLOSE_NODE,
	DELIMITER,
	LEAF,
	OPEN,
	OPEN_NODE,
	RUN,
	VALUE,
	delimiterFlags,
} from '../parse/inline-scan.ts';
import { renderCodeSpan, scanCodeSpan } from '../syntax/code-span.ts';
import { FootnoteIds, renderFootnoteReference } from '../syntax/footnote.ts';
import { linkHtml, resolveLink } from '../syntax/link.ts';
import { htmlTag, htmlText, renderHtml } from '../syntax/raw-html.ts';
import { escapeHtml, matchEnd, skipRun, skipSpace } from '../syntax/shared.ts';
import type { Budget } from '../common/budget.ts';
import type { SyntaxHooks } from '../common/syntax.ts';
import type { LiteOptions } from '../lite.ts';
import type { Inline } from '../parse/inline.ts';
import type { Reference } from '../syntax/link.ts';

// Separate from `Inline`, so that entries without HTML output don't load it.

const BR = '<br />\n';

export const OPEN_TAGS: string[] = ['<em>', '<strong>', '<del>'];
export const CLOSE_TAGS: string[] = ['</em>', '</strong>', '</del>'];

export class InlineRenderer {
	readonly #inline: Inline;
	readonly syntax: SyntaxHooks | undefined;
	readonly tagFilter: boolean;
	readonly dangerous: boolean;
	readonly budget: Budget;
	readonly notes: FootnoteIds;
	// Set by `direct`: where the text before the next construct starts, and the end of the match that starts the construct,
	// or -1.
	#begin = 0;
	#next = -1;
	readonly #nodes: number[] = [];
	readonly #kinds: number[] = [];

	constructor(inline: Inline, budget: Budget, options: LiteOptions | undefined) {
		this.#inline = inline;
		this.syntax = inline.syntax;
		this.tagFilter = options?.tagFilter ?? false;
		this.dangerous = options?.allowDangerousHtml === true;
		this.budget = budget;
		this.notes = new FootnoteIds(inline.footnotes);
	}

	// Appends `text`, trimmed by `trimInline`, to `before` as HTML, the same as `renderTree` renders its nodes.
	render(before: string, text: string): string {
		this.#inline.startText();

		const html = this.#direct(before, text, skipSpace(text, 0), false);

		if (this.#next < 0) {
			return html + text.slice(this.#begin);
		}

		this.#inline.collect(text, this.#begin, this.#next);

		return this.#renderSlots(html, text);
	}

	// Appends text and the constructs in it, up to the first one that isn't complete and simple: until then, nothing can
	// enclose or change what's before it. Characters to escape, code spans, raw HTML, and links and emphasis with only those
	// and text in them are simple. With `nested`, for the content of a link or emphasis, it stops at other links and emphasis.
	#direct(before: string, text: string, from: number, nested: boolean): string {
		const inline = this.#inline;
		const { special } = inline;
		let html = before;
		let begin = from;
		let next = matchEnd(special, text, begin);

		while (next > 0) {
			const start = next - 1;
			const code = text.charCodeAt(start);
			let construct = '';
			let end = next;

			if (code === GRAVE_ACCENT) {
				end = scanCodeSpan(inline, text, start);
				construct = inline.code === undefined ? '' : renderCodeSpan(inline.code, 0);
			} else if (code === QUOTATION_MARK || code === GREATER_THAN_SIGN) {
				construct = escapeHtml(text[start]);
			} else if (code === LESS_THAN_SIGN) {
				end = this.syntax?.rawHtml === undefined ? htmlTag(text, start) : -1;
				construct = end === -1 ? '' : renderHtml(this, text.slice(start, end), false);
			} else if (!nested) {
				construct = this.#simple(text, start, code);
				end = this.#begin;
			}

			if (construct === '') {
				break;
			}

			this.budget.fit(html.length);
			html += text.slice(begin, start) + construct;
			begin = end;
			next = matchEnd(special, text, begin);
		}

		this.#begin = begin;
		this.#next = next;

		return html;
	}

	// The HTML of the link or emphasis at `start`, or '' if it isn't simple. Sets `begin` to its end.
	#simple(text: string, start: number, code: number): string {
		const inline = this.#inline;
		const link = code === LEFT_SQUARE_BRACKET;
		const from = skipRun(text, start);
		const size = from - start;

		if (
			link
				? size > 1 || (inline.footnotes.size !== 0 && text.charCodeAt(from) === CIRCUMFLEX_ACCENT)
				: (code !== ASTERISK && code !== LOW_LINE) ||
					size > 2 ||
					(delimiterFlags(text, start, from, code, inline.gfm) & OPEN) === 0
		) {
			return '';
		}

		const content = this.#direct('', text, from, true);
		const close = this.#next - 1;

		if (close < 0 || text.charCodeAt(close) !== (link ? RIGHT_SQUARE_BRACKET : code)) {
			return '';
		}

		const html = content + text.slice(this.#begin, close);

		if (link) {
			const target = resolveLink(inline, text, start, close, true);
			const open = target && this.#open(target, false);

			if (!open) {
				return '';
			}

			this.#begin = inline.linkEnd;

			return open + html + '</a>';
		}

		const end = skipRun(text, close);

		if (
			end - close !== size ||
			(delimiterFlags(text, close, end, code, inline.gfm) & CLOSE) === 0 ||
			// A `_` can be part of an email's local part, which can also have escapes and character references.
			(code === LOW_LINE && !/[\s),:;!?]/.test(text[end] ?? ' '))
		) {
			return '';
		}

		this.#begin = end;

		return OPEN_TAGS[size - 1] + html + CLOSE_TAGS[size - 1];
	}

	#renderSlots(before: string, text: string): string {
		let html = before;
		const inline = this.#inline;
		const { value } = inline;
		const nodes = this.#nodes;
		const kinds = this.#kinds;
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
					html += this.#leaf(nodeKind[slot], value[slot], alt);
					break;
				case OPEN_NODE:
					nodes.push(slot);

					if (alt === 0) {
						html += this.#open(inline.links[slot]!, nodeKind[slot] === IMAGE);
					}

					if (nodeKind[slot] === IMAGE) {
						alt++;
					}

					break;
				case CLOSE_NODE: {
					const open = nodes.pop()!;

					if (nodeKind[open] === IMAGE) {
						alt--;
					}

					if (alt === 0) {
						html += this.#close(inline.links[open]!, nodeKind[open] === IMAGE);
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

	#leaf(kind: number, value: string, alt: number): string {
		switch (kind) {
			case BREAK:
				return alt === 0 ? BR : ' ';
			case INLINE_CODE:
				return renderCodeSpan(value, alt);
			case HTML:
				if (alt === 0) {
					return renderHtml(this, value, false);
				}

				return escapeHtml(this.dangerous ? value : htmlText(value));
			case INLINE_MATH:
				return alt === 0 ? '<' + this.syntax![INLINE_MATH]!.html(value).join('') : escapeHtml(value);
			default:
				// FOOTNOTE_REF
				return renderFootnoteReference(this.notes, value, alt);
		}
	}

	// The start tag, without the title of an image. Links and images with unsafe URLs render as their text.
	#open(link: Reference, image: boolean): string {
		const html = linkHtml(link);

		if (html === undefined) {
			return '';
		}

		return image ? '<img src="' + html.url + '" alt="' : '<a href="' + html.url + '"' + html.title + '>';
	}

	#close(link: Reference, image: boolean): string {
		const html = linkHtml(link);

		if (html === undefined) {
			return '';
		}

		return image ? '"' + html.title + ' />' : '</a>';
	}
}
