import { DecodingMode, HtmlEntityDecoder } from 'entities/decode';

let value = '';
const decoder = new HtmlEntityDecoder((unit) => {
	value += String.fromCharCode(unit);
});

// Strict mode decodes only whole names with their semicolon, as CommonMark requires.
export function decodeEntity(text: string, start: number, end: number): string | undefined {
	value = '';
	decoder.startEntity(DecodingMode.Strict);

	// The length counts the `&` and the `;`, so it covers the whole name only for a known name.
	return decoder.write(text, start) === end - start + 2 ? value : undefined;
}
