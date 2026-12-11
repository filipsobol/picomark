import { MAX_CODE_POINT } from '../common/chars.ts';

/**
 * Decodes a named character reference whose name is `text.slice(start, end)` (`amp` for `&amp;`), followed by its `;`,
 * or returns `undefined` for an unknown name. The name is only ASCII letters and digits.
 */
export type EntityDecoder = (text: string, start: number, end: number) => string | undefined;

// The longest name, `CounterClockwiseContourIntegral`, has 31 characters.
const REFERENCE = /&(?:#x([\da-f]{1,6})|#(\d{1,7})|[\da-z]{1,31});/iy;
// Like micromark, C0 and C1 controls other than whitespace, DEL, surrogates and noncharacters become U+FFFD.
// oxlint-disable-next-line no-control-regex -- see above.
const DISALLOWED = /[\0-\x08\x0b\x0e-\x1f\x7f-\x9f\p{Surrogate}\p{Noncharacter_Code_Point}]/u;
const ESCAPE = /\0|\\([!-/:-@[-`{-~])|&[#\da-z]{1,31};/gi;
// oxlint-disable-next-line no-control-regex -- see above.
const MAYBE_ESCAPE = /[\0&\\]/;

// Set by each public function from the decoder of the package that calls it (@picomark/node or @picomark/browser). A
// plugin that calls the other package changes it without restoring it, which is harmless only because both decoders
// decode names alike.
let decodeNamed: EntityDecoder;

export function setEntityDecoder(decode: EntityDecoder): void {
	decodeNamed = decode;
}

export function entity(text: string, start: number): { value: string; end: number } | null {
	REFERENCE.lastIndex = start;

	const match = REFERENCE.exec(text);

	if (match === null) {
		return null;
	}

	const [reference, hex, decimal] = match;
	const end = start + reference.length;

	if (hex === undefined && decimal === undefined) {
		const value = decodeNamed(text, start + 1, end - 1);

		return value === undefined ? null : { value, end };
	}

	const code = hex === undefined ? Number(decimal) : parseInt(hex, 16);
	const value = code > MAX_CODE_POINT ? '\uFFFD' : String.fromCodePoint(code);

	return { value: DISALLOWED.test(value) ? '\uFFFD' : value, end };
}

export function unescapeMarkdown(text: string): string {
	// Most strings have nothing to decode, which a single character class finds out much faster.
	if (!MAYBE_ESCAPE.test(text)) {
		return text;
	}

	return text.replace(ESCAPE, (match: string, escaped: string | undefined, at: number) =>
		match === '\0' ? '\uFFFD' : (escaped ?? entity(text, at)?.value ?? match),
	);
}
