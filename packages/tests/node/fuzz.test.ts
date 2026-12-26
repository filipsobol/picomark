import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { fuzz, fuzzers, isLimitError } from '../fuzz/fuzz.ts';

// A short run of every fuzzer with a fixed seed; `pnpm fuzz` runs long campaigns.
const COUNTS: Record<string, number> = {
	markdown: 2500,
	remark: 500,
	html: 1500,
	trees: 400,
	paths: 1500,
	edits: 1500,
	escape: 1500,
	safePlugins: 1000,
	idempotent: 500,
	lineEndings: 1500,
	positions: 2500,
	syntax: 1500,
	syntaxTrees: 400,
	syntaxHtml: 1000,
	mathml: 1500,
	mathmlHeadings: 1000,
	exceptions: 300,
};

// Known bugs and limitations that the run finds, as minimized inputs by fuzzer, cause and input index; each must still
// fail with that input.
const KNOWN_FAILURES: Record<string, Record<string, Record<number, string>>> = {};

test.each(Object.keys(fuzzers))('fuzzer %s finds nothing but its known failures', (name) => {
	const known = new Map(
		Object.values(KNOWN_FAILURES[name] ?? {})
			.flatMap((inputs) => Object.entries(inputs))
			.map(([index, input]) => [Number(index), input]),
	);
	const failures = fuzz(name, 1, COUNTS[name]);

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
