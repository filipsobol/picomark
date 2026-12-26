import {
	DELETE_CHARACTER,
	LEFT_PARENTHESIS,
	LEFT_SQUARE_BRACKET,
	LESS_THAN_SIGN,
	REVERSE_SOLIDUS,
	RIGHT_PARENTHESIS,
	SPACE,
} from '../common/chars.ts';
import { IMAGE, LINK, REFERENCE_COLLAPSED, REFERENCE_FULL, REFERENCE_SHORTCUT } from '../common/kinds.ts';
import { unescapeMarkdown } from './character-reference.ts';
import { backslashesBefore, escapeHtml, isPunctuation, matchEnd, skipLineSpace } from './shared.ts';
import type { Inline } from '../parse/inline.ts';
import type { Tree } from '../tree/arena.ts';
import type { Document } from '../tree/build.ts';

type LinkHtml = { url: string; title: string };

// `linkHtml` sets `html`.
export type Reference = { destination: string; title: string | null; html?: LinkHtml };

type Link = Reference & { end: number };

// The characters that `encodeURI` encodes.
const URL_UNSAFE = /[^!#$&-;=?-Z_a-z~]/;

// Normalizes like micromark's `normalizeUri`: a `%` before two ASCII letters or digits is kept as is.
export function normalizeUri(text: string): string {
	if (!URL_UNSAFE.test(text)) {
		return text;
	}

	const url = encodeURI(text.toWellFormed());

	return text.includes('%') ? url.replaceAll(/%25(?=[\da-z]{2})/gi, '%') : url;
}

// Schemes that can run code or read local files, except images that can't, the same ones as in markdown-it.
const UNSAFE_URL = /^(?:javascript|vbscript|file|data(?!:image\/(?:gif|png|jpeg|webp)[;,])):/i;

// Only for URLs that `normalizeUri` encodes for the output. Browsers ignore some characters in others, such as a tab in
// `java\tscript:`.
export function unsafeUrl(url: string): boolean {
	return UNSAFE_URL.test(url);
}

// The URL and title as attributes' HTML, or undefined if the URL is unsafe. Each reference writes its definition's again.
// Escaping them each time, instead of once per document, would take hundreds of megabytes before hostile input reaches the
// output limit.
export function linkHtml(link: Reference): LinkHtml | undefined {
	if (link.html === undefined && !unsafeUrl(link.destination)) {
		link.html = {
			url: escapeHtml(normalizeUri(link.destination)),
			title: link.title === null ? '' : ' title="' + escapeHtml(link.title) + '"',
		};
	}

	return link.html;
}

export const MAX_LABEL = 999;

const MAX_DESTINATION_DEPTH = 32;

const PLAIN_LABEL = /^[!-~](?:[ -~]*[!-~])?$/;

export function normalizeLabel(text: string): string {
	// Most labels are plain, with single spaces between words, and then normalizing is only uppercasing.
	if (PLAIN_LABEL.test(text) && !text.includes('  ')) {
		return text.toUpperCase();
	}

	const words = text.split(/[ \t\r\n]+/).filter(Boolean);

	return foldCase(words.join(' '));
}

// The `label`: the source label with escapes and character references decoded, or as given (maybe none) for inserted nodes.
export function labelOf(tree: Tree, n: number): string | undefined {
	if (tree.insertedLabels?.has(n)) {
		return tree.insertedLabels.get(n) ?? undefined;
	}

	return unescapeMarkdown(tree.label(n)!);
}

// The node with the URL and title of link or image `n`, or 0 if it renders as its text: without a definition, or with an
// unsafe URL. `keys` caches normalized labels.
export function linkTarget({ tree, definitions }: Document, n: number, keys: Map<string, string>): number {
	const kind = tree.kind(n);
	let target = n;

	if (kind !== LINK && kind !== IMAGE) {
		const label = tree.label(n)!;
		let key = keys.get(label);

		if (key === undefined) {
			keys.set(label, (key = normalizeLabel(label)));
		}

		target = definitions.get(key) ?? 0;
	}

	return target && unsafeUrl(tree.value(target)) ? 0 : target;
}

// Unicode case folding for labels, as cmark and commonmark.js do it. Dotless `ı` folds to itself but uppercases to
// `I`, so the runs between them are folded separately.
export function foldCase(text: string): string {
	if (!text.includes('ı')) {
		return text.toLowerCase().toUpperCase();
	}

	return text
		.split('ı')
		.map((part) => part.toLowerCase().toUpperCase())
		.join('ı');
}

// Offset of the first match of `stops`, a global regex for one punctuation character, from `start` on that no backslash
// escapes, or a negative number. The character before `start` can't be a backslash.
function unescaped(stops: RegExp, text: string, start: number): number {
	let i = start - 1;

	do {
		i = matchEnd(stops, text, i + 1) - 1;
	} while (i > 0 && backslashesBefore(text, i) % 2 === 1);

	return i;
}

const BRACKET = /[[\]]/g;
const ANGLE_BRACKET = /[<>]/g;
const TITLE_STOPS: Record<string, RegExp> = { '"': /"/g, "'": /'/g, '(': /[()]/g };

// The end of the brackets at `start`, which can't hold others.
function bracketsEnd(text: string, start: number): number {
	const close = unescaped(BRACKET, text, start + 1);

	return text[close] === ']' ? close + 1 : -1;
}

export function linkLabel(text: string, start: number): number {
	const end = bracketsEnd(text, start);
	const length = end - start - 2;

	// The limit is in code points, of one or two UTF-16 units, which are counted only if the length doesn't decide.
	return length <= MAX_LABEL ||
		(length <= 2 * MAX_LABEL && Array.from(text.slice(start + 1, end - 1)).length <= MAX_LABEL)
		? end
		: -1;
}

export function destinationEnd(text: string, start: number): number {
	let i = start;

	if (text.charCodeAt(start) === LESS_THAN_SIGN) {
		const close = unescaped(ANGLE_BRACKET, text, start + 1);

		return text[close] === '>' && !text.slice(start, close).includes('\n') ? close + 1 : -1;
	}

	let depth = 0;

	for (; i < text.length; i++) {
		const code = text.charCodeAt(i);

		if (code <= SPACE || code === DELETE_CHARACTER) {
			break;
		}

		if (code === REVERSE_SOLIDUS && isPunctuation(text.charCodeAt(i + 1))) {
			i++;
		} else if (code === LEFT_PARENTHESIS) {
			if (++depth > MAX_DESTINATION_DEPTH) {
				return -1;
			}
		} else if (code === RIGHT_PARENTHESIS) {
			if (depth === 0) {
				break;
			}

			depth--;
		}
	}

	return i === start || depth !== 0 ? -1 : i;
}

export function destination(text: string, start: number, end: number): string {
	return unescapeMarkdown(
		text.charCodeAt(start) === LESS_THAN_SIGN ? text.slice(start + 1, end - 1) : text.slice(start, end),
	);
}

// Inline content has no blank lines, which would end the title.
export function titleEnd(text: string, start: number): number {
	const stops = TITLE_STOPS[text[start]];
	const close = stops === undefined ? -1 : unescaped(stops, text, start + 1);

	return close < 0 || text[close] === '(' ? -1 : close + 1;
}

function inlineLink(text: string, start: number): Link | null {
	const link: Link = { destination: '', title: null, end: 0 };
	let i = skipLineSpace(text, start + 1);

	if (text.charCodeAt(i) !== RIGHT_PARENTHESIS) {
		const dest = destinationEnd(text, i);

		if (dest === -1) {
			return null;
		}

		link.destination = destination(text, i, dest);
		i = skipLineSpace(text, dest);

		// A title needs whitespace before it.
		const title = i === dest ? -1 : titleEnd(text, i);

		if (title !== -1) {
			link.title = unescapeMarkdown(text.slice(i + 1, title - 1));
			i = skipLineSpace(text, title);
		}
	}

	link.end = i + 1;

	return text.charCodeAt(i) === RIGHT_PARENTHESIS ? link : null;
}

// Sets `linkEnd`, `linkLabel` and `referenceType`. `shortcut` says whether no bracket opened inside the brackets, so they
// can be a shortcut reference.
export function resolveLink(
	inline: Inline,
	text: string,
	start: number,
	close: number,
	shortcut: boolean,
): Reference | Link | undefined {
	const refs = inline.refs;
	const end = close + 1;

	inline.linkLabel = null;
	inline.linkEnd = end;

	if (text.charCodeAt(end) === LEFT_PARENTHESIS) {
		const direct = inlineLink(text, end);

		if (direct) {
			inline.linkEnd = direct.end;

			return direct;
		}
	}

	if (refs.size === 0) {
		return undefined;
	}

	const labelEnd = text.charCodeAt(end) === LEFT_SQUARE_BRACKET ? linkLabel(text, end) : -1;

	if (labelEnd > end + 2) {
		inline.linkLabel = text.slice(end + 1, labelEnd - 1);

		const key = normalizeLabel(inline.linkLabel);

		if (key) {
			inline.linkEnd = labelEnd;
			inline.referenceType = REFERENCE_FULL;

			return refs.get(key);
		}
	}

	if (!shortcut || linkLabel(text, start) !== end) {
		return undefined;
	}

	inline.linkLabel = text.slice(start + 1, close);

	if (labelEnd === end + 2) {
		inline.linkEnd = labelEnd;
		inline.referenceType = REFERENCE_COLLAPSED;
	} else {
		inline.referenceType = REFERENCE_SHORTCUT;
	}

	return refs.get(normalizeLabel(inline.linkLabel));
}
