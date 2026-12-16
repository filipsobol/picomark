import { ENTITIES } from './entities.ts';

const UPPERCASE_A = 65;

// The names that start with one letter, without that letter, by its index in `ENTITIES`. Each is built on first use, as
// most documents have few named references or none.
const letters: Record<string, string>[] = [];

function readLetter(index: number): Record<string, string> {
	// Without a prototype, so that `&constructor;` stays text.
	const values: Record<string, string> = Object.create(null);
	// A name can start with a digit, but none of the known ones do.
	const list = ENTITIES[index]?.split(' ') ?? [];

	for (let i = 0; i < list.length; i += 2) {
		values[list[i]] = list[i + 1];
	}

	return values;
}

// Core passes only ASCII letters and digits as the name.
export function decodeEntity(text: string, start: number, end: number): string | undefined {
	const index = text.charCodeAt(start) - UPPERCASE_A;

	letters[index] ??= readLetter(index);

	return letters[index][text.slice(start + 1, end)];
}
