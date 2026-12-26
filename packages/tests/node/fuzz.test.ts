import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { fuzz, fuzzers, isLimitError } from '../fuzz/fuzz.ts';

// Known bugs and limitations that the run finds, as minimized inputs by fuzzer, cause and input index; each must still
// fail with that input.
const KNOWN_FAILURES: Record<string, Record<string, Record<number, string>>> = {};

// A short run of every fuzzer with a fixed seed; `pnpm fuzz` runs long campaigns.
test.each(Object.keys(fuzzers))('fuzzer %s finds nothing but its known failures', (name) => {
	const known = new Map(
		Object.values(KNOWN_FAILURES[name] ?? {})
			.flatMap((inputs) => Object.entries(inputs))
			.map(([index, input]) => [Number(index), input]),
	);
	const failures = fuzz(name, 1, fuzzers[name].testCount);

	expect(failures.filter((failure) => known.get(failure.index) !== failure.input)).toStrictEqual([]);

	const fixed = [...known.keys()].filter((index) => !failures.some((failure) => failure.index === index));

	expect(fixed, 'known failures that no longer fail').toStrictEqual([]);
});

test('fuzzers accept only the documented limit errors', () => {
	const thrown = (run: () => unknown) => {
		try {
			run();
		} catch (error) {
			return error;
		}
	};

	expect(isLimitError(thrown(() => markdownToMarkdown('> '.repeat(5000) + 'a\n' + 'b\n'.repeat(20_000))))).toBe(true);
	expect(isLimitError(thrown(() => htmlToMarkdown('<div>'.repeat(600))))).toBe(true);
	expect(isLimitError(thrown(() => markdownToHtml('[a]: /' + 'u'.repeat(5000) + '\n\n' + '[a]'.repeat(5000))))).toBe(
		true,
	);

	const fonts = Array.from({ length: 200 }, (_, i) => `<p><font color=${i}>x`).join('');

	expect(isLimitError(thrown(() => htmlToMarkdown(fonts)))).toBe(true);
	expect(isLimitError(thrown(() => 'a'.repeat(2 ** 30)))).toBe(false);
	expect(isLimitError(new RangeError('Maximum call stack size exceeded'))).toBe(false);
});
