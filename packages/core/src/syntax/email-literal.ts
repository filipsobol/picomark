import { FULL_STOP, HYPHEN_MINUS, LOW_LINE, PLUS_SIGN } from '../common/chars.ts';
import { closeCount, dropDelimiters, lastOpen, slotFrom, slotKind, slotTo } from '../parse/inline-delimiters.ts';
import { DELIMITER, OPEN, OPEN_NODE, RUN, VALUE, delimiterFlags } from '../parse/inline-scan.ts';
import { unescapeMarkdown } from './character-reference.ts';
import { alphanumeric, letter, matchEnd, skipRun } from './shared.ts';
import type { Inline } from '../parse/inline.ts';

// GFM email literals, with or without `mailto:` or `xmpp:`. Like in remark, they bind tighter than emphasis, except for
// `_` runs at their ends, which are emphasis if they pair up, as on GitHub.

// Letters, digits, `-`, `.` before a letter or digit, and `_` before a letter, digit or another `_`, but not first.
const DOMAIN = /(?!_)[\w.-]*?(?!\.[a-z\d]|[a-z\d-]|_\w)/iy;
const PROTOCOL = /(?<![\w.+-])(?:mailto|xmpp):$/;
// The longest protocol and the character before it.
const MAX_PROTOCOL = 8;
const XMPP_RESOURCE = /\/[a-z\d@.]*[a-z\d@]/iy;

function localCharacter(code: number): boolean {
	return alphanumeric(code) || code === FULL_STOP || code === HYPHEN_MINUS || code === LOW_LINE || code === PLUS_SIGN;
}

function localStart(text: string, begin: number, end: number): number {
	let i = end;

	while (i > begin && localCharacter(text.charCodeAt(i - 1))) {
		i--;
	}

	return i;
}

// Whether a `_` in the local part from `start` to `at` may be emphasis: one after `.`, `+` or `-`, or an unescaped one at a
// word's end if the last `_` up to `start` can open. The search stops at the previous such local part, so it's linear.
function ambiguousLocal(text: string, start: number, at: number): boolean {
	const local = text.slice(start, at);

	if (/[.+-]_/.test(local)) {
		return true;
	}

	if (!/(?<!\\)_(?:[.+-]|$)/.test(local)) {
		return false;
	}

	const opener = text.lastIndexOf('_', start);

	return opener !== -1 && (delimiterFlags(text, opener, opener + 1, LOW_LINE, true) & OPEN) !== 0;
}

function joinsLocal(inline: Inline, text: string, slot: number): boolean {
	switch (slotKind[slot]) {
		case RUN:
			return true;
		case VALUE:
			return inline.value[slot].length === 1 && localCharacter(inline.value[slot].charCodeAt(0));
		case DELIMITER:
			return text.charCodeAt(slotFrom[slot]) === LOW_LINE;
		default:
			return false;
	}
}

export function parseEmailLiteral(inline: Inline, text: string, at: number, begin: number): number {
	let stop = matchEnd(DOMAIN, text, at + 1);

	while (text.charCodeAt(stop - 1) === LOW_LINE) {
		stop--;
	}

	if (!letter(text.charCodeAt(stop - 1)) || !text.slice(at, stop).includes('.')) {
		return -1;
	}

	let first = inline.slots;
	let edge = begin;
	let start = localStart(text, begin, at);

	while (start === edge && first > 0 && joinsLocal(inline, text, first - 1)) {
		first--;
		edge = slotFrom[first];
		start = slotKind[first] === VALUE ? edge : localStart(text, edge, slotTo[first]);
	}

	const run = text.charCodeAt(start) === LOW_LINE ? skipRun(text, start) : start;

	// Only `_` isn't enough, so that mentions such as `_@jane.doe_` stay emphasis.
	if (run === at || ambiguousLocal(text, start, at)) {
		return -1;
	}

	// The email replaces the slots of its local part, except for a `_` run that may open emphasis.
	inline.slots = first;
	dropDelimiters(first);

	if (run > start && inline.delimiterRun(text, edge, start, run, LOW_LINE)) {
		edge = start = run;
	}

	return addEmail(inline, text, edge, start, stop);
}

function addEmail(inline: Inline, text: string, edge: number, localPart: number, domainEnd: number): number {
	const protocol = PROTOCOL.exec(text.slice(Math.max(0, edge - 1, localPart - MAX_PROTOCOL), localPart))?.[0] ?? '';
	const start = localPart - protocol.length;
	const stop = protocol === 'xmpp:' ? Math.max(domainEnd, matchEnd(XMPP_RESOURCE, text, domainEnd)) : domainEnd;

	if (start > edge) {
		inline.slot(RUN, edge, start);
	}

	const value = unescapeMarkdown(text.slice(start, stop));

	inline.scan.literalStop = stop;

	const open = inline.pushLiteral(protocol === '' ? 'mailto:' + value : value, value, start);

	if (text.charCodeAt(start - 1) === LOW_LINE || text.charCodeAt(stop) === LOW_LINE) {
		inline.emails.push(open);
	}

	return stop;
}

// Once emphasis is paired, settles the emails next to a `_` run: an unpaired run before one is part of it, and one after
// it makes it text.
export function resolveEmailLiterals(inline: Inline, text: string): void {
	const { value } = inline;

	for (const open of inline.emails) {
		const before = open - 1;
		const after = open + 3;

		// Already text inside a link.
		if (slotKind[open] !== OPEN_NODE) {
			continue;
		}

		if (text.charCodeAt(slotTo[open]) === LOW_LINE && closeCount[after] === 0) {
			inline.unlink(open);
		} else if (
			text.charCodeAt(slotFrom[open] - 1) === LOW_LINE &&
			lastOpen[before] === 0 &&
			closeCount[before] === 0
		) {
			slotFrom[open] = slotFrom[open + 1] = slotTo[before] = slotFrom[before];
			value[open + 1] = unescapeMarkdown(text.slice(slotFrom[open], slotTo[open]));
			value[open] = 'mailto:' + value[open + 1];
		}
	}
}
