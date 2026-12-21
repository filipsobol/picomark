// Derived in part from cmark-gfm's `extensions/autolink.c` (BSD-2-Clause, © John MacFarlane), which is based on Rinku (ISC,
// © Vicent Marti); see LICENSE.
import {
	AMPERSAND,
	ASCII_SIZE,
	COMMERCIAL_AT,
	FULL_STOP,
	HYPHEN_MINUS,
	LESS_THAN_SIGN,
	LOW_LINE,
	RIGHT_PARENTHESIS,
	SEMICOLON,
} from '../common/chars.ts';
import { RUN } from '../parse/inline-scan.ts';
import { parseEmailLiteral } from './email-literal.ts';
import { alphanumeric, asciiSpace, letter } from './shared.ts';
import type { Inline } from '../parse/inline.ts';

const LITERAL_BEFORE = /[\s*_~(]/;
const LITERAL_TRAILING = /* @__PURE__ */ Uint8Array.from({ length: ASCII_SIZE }, (_, code) =>
	Number('?!.,:*_~\'"'.includes(String.fromCharCode(code))),
);

// Domains with underscores in their last two segments still link when this long, as in cmark-gfm.
const MAX_UNDERSCORE_DOTS = 10;
const SPACE_OR_PUNCTUATION = /[\s\p{P}]/u;

// Like remark, whitespace as in JavaScript's `\s` ends a literal autolink, and so does `<`.
function endsLiteral(code: number): boolean {
	return code === LESS_THAN_SIGN || (code < ASCII_SIZE ? asciiSpace(code) : /\s/.test(String.fromCharCode(code)));
}

function domainCharacter(text: string, i: number): boolean {
	const code = text.charCodeAt(i);

	if (code < ASCII_SIZE) {
		return alphanumeric(code) || code === HYPHEN_MINUS;
	}

	return !SPACE_OR_PUNCTUATION.test(String.fromCodePoint(text.codePointAt(i)!));
}

function trailingEnd(text: string, start: number): number {
	let i = start;

	while (
		i < text.length &&
		(text.charCodeAt(i) === RIGHT_PARENTHESIS || LITERAL_TRAILING[text.charCodeAt(i)] === 1)
	) {
		i++;
	}

	return i;
}

// Any non-ASCII character except whitespace and Unicode punctuation (P, not S) counts as a letter. Like remark, `.`
// and `_` that only precede trailing punctuation end the domain.
function domainEnd(text: string, start: number): number {
	let dots = 0;
	let underscores = 0;
	let previousUnderscores = 0;
	// End of the trailing punctuation after the latest `.` or `_`; later ones in the same run share it.
	let next = start;
	let i = start;

	for (; i < text.length; i++) {
		const code = text.charCodeAt(i);

		if (code === FULL_STOP || code === LOW_LINE) {
			if (next <= i) {
				next = trailingEnd(text, i + 1);
			}

			if (next >= text.length || endsLiteral(text.charCodeAt(next))) {
				break;
			}

			if (code === LOW_LINE) {
				underscores++;
			} else {
				previousUnderscores = underscores;
				underscores = 0;
				dots++;
			}
		} else if (!domainCharacter(text, i)) {
			break;
		}
	}

	if (i === start) {
		return -1;
	}

	return (underscores || previousUnderscores) && dots <= MAX_UNDERSCORE_DOTS ? -1 : i;
}

// Drops trailing punctuation, unbalanced closing parentheses and a trailing entity-like `&name;` from the path.
function literalEnd(text: string, start: number, from: number): number {
	let stop = from;
	// How many more `)` than `(` there are, counted at the first trailing `)`.
	let unbalanced: number | undefined;

	while (stop < text.length && !endsLiteral(text.charCodeAt(stop))) {
		stop++;
	}

	while (stop > start) {
		const code = text.charCodeAt(stop - 1);

		if (code === RIGHT_PARENTHESIS) {
			unbalanced ??= text.slice(from, stop).split(')').length - text.slice(from, stop).split('(').length;

			if (unbalanced <= 0) {
				break;
			}

			unbalanced--;
			stop--;
		} else if (code === SEMICOLON) {
			let name = stop - 2;

			while (name > start && letter(text.charCodeAt(name))) {
				name--;
			}

			stop = name < stop - 2 && text.charCodeAt(name) === AMPERSAND ? name : stop - 1;
		} else if (LITERAL_TRAILING[code]) {
			stop--;
		} else {
			break;
		}
	}

	return stop;
}

function wwwLiteral(inline: Inline, text: string, at: number): number {
	const start = at - 3;

	if (start !== 0 && !LITERAL_BEFORE.test(text[start - 1])) {
		return -1;
	}

	const domain = domainEnd(text, start);

	if (domain === -1) {
		return -1;
	}

	inline.scan.literalStop = literalEnd(text, start, domain);

	// A bare `www.` is not a link.
	return inline.scan.literalStop > at + 1 ? start : -1;
}

function schemeLiteral(inline: Inline, text: string, at: number, begin: number): number {
	let start = at;

	while (start > begin && letter(text.charCodeAt(start - 1))) {
		start--;
	}

	const scheme = text.slice(start, at).toLowerCase();

	// Unlike `www.`, cmark-gfm and remark only require a non-letter before the scheme.
	// Like remark and GitHub, not `ftp://`, which cmark-gfm's spec tests link.
	if ((scheme !== 'http' && scheme !== 'https') || letter(text.charCodeAt(start - 1))) {
		return -1;
	}

	// Like remark and GitHub, the domain can't start with punctuation.
	const first = text.charCodeAt(at + 3);

	if (first === HYPHEN_MINUS || first === FULL_STOP) {
		return -1;
	}

	const domain = domainEnd(text, at + 3);

	if (domain === -1) {
		return -1;
	}

	inline.scan.literalStop = literalEnd(text, start, domain);

	return start;
}

export function parseLiteralAutolink(inline: Inline, text: string, i: number, begin: number, code: number): number {
	if (code === COMMERCIAL_AT) {
		return parseEmailLiteral(inline, text, i, begin);
	}

	let source = text;

	// Brackets may become a link, which can't hold others: URLs in them wait for a second scan (see `collect`).
	if (inline.bracketCount !== 0) {
		if (inline.masked === '') {
			inline.skipped ||= i;

			return -1;
		}

		source = inline.masked;
	}

	const start = code === FULL_STOP ? wwwLiteral(inline, source, i) : schemeLiteral(inline, source, i, begin);

	if (start === -1) {
		return -1;
	}

	if (start > begin) {
		inline.slot(RUN, begin, start);
	}

	const stop = inline.scan.literalStop;
	const value = text.slice(start, stop).replaceAll('\0', '\uFFFD');

	inline.pushLiteral(code === FULL_STOP ? 'http://' + value : value, value, start);

	return stop;
}
