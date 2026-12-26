import { MAX_CODE_POINT } from '../common/chars.ts';

/**
 * Decodes a named character reference whose name is `text.slice(start, end)` (`amp` for `&amp;`), followed by its `;`,
 * or returns `undefined` for an unknown name. The name is only ASCII letters and digits.
 */
export type EntityDecoder = (text: string, start: number, end: number) => string | undefined;

// The longest name, `CounterClockwiseContourIntegral`, has 31 characters.
const REFERENCE = /&(?:#x([\da-f]{1,6})|#(\d{1,7})|[\da-z]{1,31});/iy;
// As in the CommonMark spec, NUL and invalid code points become U+FFFD. Unlike in micromark, other controls and
// noncharacters stay, so what the writer encodes reads back the same.
const INVALID = /[\0\p{Surrogate}]/u;
const ESCAPE = /\\([!-/:-@[-`{-~])|&[#\da-z]{1,31};/gi;
const MAYBE_ESCAPE = /[&\\]/;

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

	return { value: INVALID.test(value) ? '\uFFFD' : value, end };
}

export function unescapeMarkdown(text: string): string {
	// Most strings have nothing to decode, which a single character class finds out much faster.
	if (!MAYBE_ESCAPE.test(text)) {
		return text;
	}

	return text.replace(
		ESCAPE,
		(match: string, escaped: string | undefined, at: number) => escaped ?? entity(text, at)?.value ?? match,
	);
}
