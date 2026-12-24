import type { Syntax, SyntaxHooks } from '@picomark/core/internal';

const LOW_LINE = 95;
// Two code points, which can take two code units each.
const BEFORE_SIZE = 4;
// Hangul, and East Asian wide, fullwidth and halfwidth characters that aren't emoji by default, from
// https://github.com/tats-u/markdown-cjk-friendly/blob/main/ranges.md. JavaScript has no character class for them.
const CJK =
	'\\u1100-\\u11ff\\u20a9\\u2329-\\u232a\\u2630-\\u2637\\u268a-\\u268f\\u2e80-\\u2e99\\u2e9b-\\u2ef3\\u2f00-\\u2fd5\\u2ff0-\\u303e\\u3041-\\u3096\\u3099-\\u30ff\\u3105-\\u312f\\u3131-\\u318e\\u3190-\\u31e5\\u31ef-\\u321e\\u3220-\\u3247\\u3250-\\ua48c\\ua490-\\ua4c6\\ua960-\\ua97c\\uac00-\\ud7a3\\ud7b0-\\ud7c6\\ud7cb-\\ud7fb\\uf900-\\ufaff\\ufe10-\\ufe19\\ufe30-\\ufe52\\ufe54-\\ufe66\\ufe68-\\ufe6b\\uff01-\\uffbe\\uffc2-\\uffc7\\uffca-\\uffcf\\uffd2-\\uffd7\\uffda-\\uffdc\\uffe0-\\uffe6\\uffe8-\\uffee\\u{16fe0}-\\u{16fe4}\\u{16ff0}-\\u{16ff6}\\u{17000}-\\u{18cda}\\u{18cff}-\\u{18d20}\\u{18d80}-\\u{18df2}\\u{18e00}-\\u{19191}\\u{191a0}-\\u{191d2}\\u{1aff0}-\\u{1aff3}\\u{1aff5}-\\u{1affb}\\u{1affd}-\\u{1affe}\\u{1b000}-\\u{1b128}\\u{1b132}\\u{1b150}-\\u{1b152}\\u{1b155}\\u{1b164}-\\u{1b168}\\u{1b170}-\\u{1b2fb}\\u{1d300}-\\u{1d356}\\u{1d360}-\\u{1d376}\\u{1f1ae}\\u{1f200}\\u{1f202}\\u{1f210}-\\u{1f219}\\u{1f21b}-\\u{1f22e}\\u{1f230}-\\u{1f231}\\u{1f237}\\u{1f23b}\\u{1f240}-\\u{1f248}\\u{1f260}-\\u{1f265}\\u{1f7da}\\u{20000}-\\u{3fffd}';
const STARTS_WITH_CJK = new RegExp(`^[${CJK}]`, 'u');
// Also with a variation selector, which picks another shape for the character before it. After a curly quote, U+FE01
// picks the fullwidth one. The last range has the selectors for ideographs.
const ENDS_WITH_CJK = new RegExp(`(?:[${CJK}\\u{e0100}-\\u{e01ef}]|[‘’“”]\\ufe01)[\\ufe00-\\ufe0e]?$`, 'u');

/** Lets `*` and `~` open and close next to punctuation in Chinese, Japanese and Korean text, as in `**「重要」**です`. */
export function cjk(): Syntax {
	return {
		emphasis: {
			both(code, left, right, start = left.length, end = 0) {
				const before = left.slice(Math.max(0, start - BEFORE_SIZE), start);
				const after = right.slice(end, end + 2);

				// Markdown doesn't count U+FEFF as whitespace, but `\s` does.
				if (code === LOW_LINE || !/[\S\ufeff]$/.test(before) || !/^[\S\ufeff]/.test(after)) {
					return false;
				}

				return ENDS_WITH_CJK.test(before) || STARTS_WITH_CJK.test(after);
			},
		},
	} satisfies SyntaxHooks;
}
