import { matchEnd } from './shared.ts';
import type { Inline } from '../parse/inline.ts';

// oxlint-disable-next-line no-control-regex -- control characters end a URI, except NUL, which becomes U+FFFD.
const URI = /[^][a-z][a-z\d+.-]{1,31}:[^\x01-\x20\x7f<>]*>/iy;
// The lookahead finds a domain label that's empty, starts or ends with `-`, or has more than 63 characters, as a group
// repeated per label would overflow V8's regex stack on long input.
const EMAIL = /[^][\w.!#$%&'*+/=?^`{|}~-]+@(?![a-z\d.-]*?(?:(?<=[@.])(?:[.>-]|[^.>]{64})|-[.>]))[a-z\d.-]+>/iy;

// The end of the autolink at `start`, negative for an email, or 0. `start` must be at a `<`, which isn't checked.
export function autolink(text: string, start: number): number {
	const uri = matchEnd(URI, text, start);

	if (uri !== -1) {
		return uri;
	}

	const email = matchEnd(EMAIL, text, start);

	return email === -1 ? 0 : -email;
}

export function parseAutolink(inline: Inline, text: string, i: number): number {
	const link = autolink(text, i);

	if (link === 0) {
		return -1;
	}

	const end = Math.abs(link);
	const value = text.slice(i + 1, end - 1).replaceAll('\0', '\uFFFD');

	inline.autolink(link < 0 ? 'mailto:' + value : value, value, i, end, 1);

	return end;
}
