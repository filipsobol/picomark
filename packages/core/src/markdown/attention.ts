// Derived from mdast-util-to-markdown's `encode-info`, `container-phrasing` and `character` (MIT, © Titus Wormer); see
// LICENSE.
// Writes emphasis, strong and strikethrough spans: the characters around a marker are encoded as character references
// where it wouldn't open or close next to them.
import { LAST_BMP_CODE_POINT } from '../common/chars.ts';
import { codePointBefore } from '../parse/inline-scan.ts';
import { backslashesBefore } from '../syntax/shared.ts';
import { PUNCTUATION, WHITESPACE, classifyCharacter, encodeCharacterReference } from './escape.ts';
import type { SyntaxHooks } from '../common/syntax.ts';

const INSIDE = 1;
const OUTSIDE = 2;

/** `inner` between `marker`s, and whether the characters `before` and `after` the span need encoding. */
export function writeSpan(
	inner: string,
	marker: string,
	before: string,
	after: string,
	syntax: SyntaxHooks | undefined,
): [string, boolean, boolean] {
	const emphasis = syntax?.emphasis;
	const code = marker.charCodeAt(0);
	const open = emphasis?.both(code, before, inner)
		? 0
		: encodeInfo(codePointBefore(before, before.length), inner.codePointAt(0)!, marker);
	let value = open & INSIDE ? encodeFirst(inner) : inner;
	const close = emphasis?.both(code, value, after)
		? 0
		: encodeInfo(after.codePointAt(0)!, codePointBefore(value, value.length), marker);

	if (close & INSIDE) {
		value = encodeLast(value);
	}

	return [marker + value + marker, (open & OUTSIDE) !== 0, (close & OUTSIDE) !== 0];
}

export function firstCharacter(value: string): string {
	const code = value.codePointAt(0);

	return code === undefined ? '' : String.fromCodePoint(code);
}

export function lastCharacter(value: string): string {
	const code = value.codePointAt(value.length - 2);

	return code !== undefined && code > LAST_BMP_CODE_POINT ? value.slice(-2) : value.slice(-1);
}

export function encodeFirst(value: string): string {
	const character = firstCharacter(value);

	return encodeCharacterReference(character.codePointAt(0)!) + value.slice(character.length);
}

export function encodeLast(value: string): string {
	const character = lastCharacter(value);
	const rest = value.slice(0, value.length - character.length);
	const escape = backslashesBefore(rest, rest.length) % 2 ? '\\' : '';

	return rest + escape + encodeCharacterReference(character.codePointAt(0)!);
}

function encodeInfo(outside: number, inside: number, marker: string): number {
	const outsideKind = classifyCharacter(outside);
	const insideKind = classifyCharacter(inside);

	if (insideKind === WHITESPACE) {
		return outsideKind === PUNCTUATION ? INSIDE : INSIDE | OUTSIDE;
	}

	if (outsideKind !== 0) {
		return 0;
	}

	if (insideKind === PUNCTUATION) {
		return OUTSIDE;
	}

	return marker.startsWith('_') ? INSIDE | OUTSIDE : 0;
}
