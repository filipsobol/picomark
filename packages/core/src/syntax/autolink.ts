import { matchEnd } from './shared.ts';
import type { Inline } from '../parse/inline.ts';

// oxlint-disable-next-line no-control-regex -- control characters end a URI, except NUL, which only text from plugins can have.
const URI = /[^][a-z][a-z\d+.-]{1,31}:[^\x01-\x20\x7f<>]*>/iy;
// The lookahead finds a domain label that's empty, starts or ends with `-`, or has more than 63 characters, as a group
// repeated per label would overflow V8's regex stack on long input.
const EMAIL = /[^][\w.!#$%&'*+/=?^`{|}~-]+@(?![a-z\d.-]*?(?:(?<=[@.])(?:[.>-]|[^.>]{64})|-[.>]))[a-z\d.-]+>/iy;

// The end of the autolink at `start`, or -1. `start` must be at a `<`, which isn't checked.
export function autolink(text: string, start: number): number {
	const uri = matchEnd(URI, text, start);

	return uri === -1 ? matchEnd(EMAIL, text, start) : uri;
}

export function parseAutolink(inline: Inline, text: string, i: number): number {
	const end = autolink(text, i);

	if (end === -1) {
		return -1;
	}

	const value = text.slice(i + 1, end - 1);

	// Emails have no `:`.
	inline.autolink(value.includes(':') ? value : 'mailto:' + value, value, i, end, 1);

	return end;
}
