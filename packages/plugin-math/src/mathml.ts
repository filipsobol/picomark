import type { Syntax, SyntaxHooks } from '@picomark/core/internal';

// Not `<math/>`, which has no content.
const START_TAG = /^<math[\s>](?![^]*\/>$)/i;
const END_TAG = /<\/math\s*>/i;
// Start and end tags, which have a `/` as group 1. Not `<math/>`, or `\</math>`, which is text after an HTML block. Also
// not a start tag that's cut off at the end, as `continues` cuts at a blank line, and its `/>` can come after that.
const TAG = /(?<!\\)<(\/?)math(?=[\s/>])(?![^<>]*\/>|(?<!\/math)[^<>]*$)/i;

/**
 * Leaves MathML formulas alone: everything in `<math>…</math>` stays as written, instead of being read as Markdown.
 * Formulas are raw HTML, so they show as text without `allowDangerousHtml`, and aren't checked with it.
 *
 * ```ts
 * markdownToHtml('<math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math>', {
 * 	allowDangerousHtml: true,
 * 	syntax: [mathml()]
 * });
 * // '<p><math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math></p>\n'
 * ```
 */
export function mathml(): Syntax {
	return {
		rawHtml: {
			inlineEnd(text, start, end) {
				if (!START_TAG.test(text.slice(start, end))) {
					return end;
				}

				const tag = END_TAG.exec(text.slice(end));

				// Without an end, the formula may still be being written.
				return tag ? end + tag.index + tag[0].length : text.length;
			},
			// Only if a formula is open and the next tag ends it. Otherwise the open one is only a mention of `<math>`, which
			// mustn't take in the rest of the document.
			continues({ source, data, pos }, block) {
				// The end tag of the last formula with a blank line, so that no part of the source is searched twice.
				const from = data.indent(block) || data.start(block);

				if (pos < from) {
					return true;
				}

				// `split` also returns group 1 of each tag, so the last tag comes second to last.
				const open = source.slice(from, pos).split(TAG).at(-2) === '';
				const next = open && TAG.exec(source.slice(pos));

				if (!next || !next[1]) {
					return false;
				}

				data.setIndent(block, pos + next.index);

				return true;
			},
			// As in `continues`, only what's between a start tag and an end tag right after it. The `<` keeps lines that a tag was
			// on from looking blank.
			outside: (html) =>
				html
					.split(TAG)
					.filter((_, i, parts) => parts[i - 1] !== '' || !parts[i + 1])
					.join('<'),
		},
	} satisfies SyntaxHooks;
}
