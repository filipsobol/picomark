// The `speed` fuzzer, for campaigns only (`pnpm fuzz --only speed`): it builds inputs at size n and 4n from a random
// unit, by repetition, nesting or both, times every entry point, and reports cases where 4 times the input takes much
// more than 4 times as long, confirmed at a larger size.

import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown, htmlToMdast } from '@picomark/node/html';
import { MARKDOWN_TOKENS, html, isLimitError, pick, rng, tokens } from './fuzz.ts';
import type { Failure, Random } from './fuzz.ts';
import type { Plugin } from '@picomark/node';

const noop: Plugin = { name: 'noop', text() {} };
const MARKDOWN_ENTRIES: Record<string, (input: string) => unknown> = {
	markdownToHtml,
	'markdownToHtml with a plugin': (input) => markdownToHtml(input, { plugins: [noop] }),
	'markdownToHtml with raw HTML': (input) => markdownToHtml(input, { allowDangerousHtml: true, tagFilter: true }),
	markdownToMdast,
	markdownToHast,
	markdownToMarkdown,
};
const HTML_ENTRIES: Record<string, (input: string) => unknown> = { htmlToMdast, htmlToMarkdown };

// Inputs of about this many characters at n; the check runs at n and 4n, and confirms at 4n and 16n.
const SIZE = 8000;
// Cases faster than this at 4n are noise.
const MIN_MS = 5;
// Linear time gives a ratio of about 4; quadratic about 16. Both steps, n to 4n and 4n to 16n, must exceed it, the
// second by more, as load can make a linear case grow almost 9 times in one step.
const MAX_RATIO = 8;
const CONFIRM_RATIO = 10;
// A case this slow at 4n is reported without the 16n run, which could take minutes.
const SLOW_MS = 2000;
const RUNS = 3;

// Prefixes and wrappers that nest, from both syntaxes.
const MARKDOWN_NESTING = ['> ', '- ', '1. ', '* ', '[', '*', '_', '~~', '`', '[^a]: ', '    ', '<del>', '![', '|'];
const HTML_NESTING = ['del', 'b', 'i', 'em', 'a href=u', 'div', 'ul', 'li', 'blockquote', 'table', 'td', 'p', 'span'];

HTML_NESTING.push('q', 'video', 'center', 'figure', 'pre', 'h1', 'dl', 'dt', 'select', 'option', 'code', 'sub');

type Shape = { name: string; make: (n: number) => string };

function shape(random: Random, unit: string, isHtml: boolean): Shape {
	const x = random();

	if (x < 0.25) {
		return { name: 'unit × n', make: (n) => unit.repeat(n) };
	}

	const tags = Array.from({ length: 1 + Math.floor(random() * 2) }, () =>
		isHtml ? pick(random, HTML_NESTING) : pick(random, MARKDOWN_NESTING),
	);
	const open = isHtml ? tags.map((tag) => `<${tag}>`).join('') : tags.join('');
	const close = isHtml
		? tags
				.map((tag) => `</${tag.split(' ')[0]}>`)
				.toReversed()
				.join('')
		: '';
	const o = JSON.stringify(open);

	if (x < 0.45) {
		return { name: `${o} + unit × n`, make: (n) => open + unit.repeat(n) };
	}

	if (x < 0.7) {
		return { name: `${o} × n + unit`, make: (n) => open.repeat(n) + unit };
	}

	if (isHtml && x < 0.85) {
		return {
			name: `${o} × n + unit + closing tags`,
			make: (n) => open.repeat(n) + unit + close.repeat(n),
		};
	}

	return { name: `(${o} + unit) × n`, make: (n) => (open + unit).repeat(n) };
}

function time(entry: (input: string) => unknown, input: string): number {
	let best = Infinity;

	for (let run = 0; run < RUNS; run++) {
		const start = performance.now();

		try {
			entry(input);
		} catch (error) {
			// Rejecting an input takes linear time too.
			if (!isLimitError(error)) {
				throw error;
			}
		}

		best = Math.min(best, performance.now() - start);

		if (best > SLOW_MS) {
			break;
		}
	}

	return best;
}

/**
 * Runs `count` cases from `seed` and returns the superlinear ones. Each is also passed to `report` as soon as it's
 * found, so a run killed by a timeout still leaves them.
 */
export function speed(
	seed: number,
	count: number,
	report: (failure: Failure & { index: number }) => void = () => {},
): (Failure & { index: number })[] {
	const random = rng(seed);
	const failures: (Failure & { index: number })[] = [];
	const ms = (value: number) => value.toFixed(0) + ' ms';

	for (let index = 0; index < count; index++) {
		const isHtml = random() < 0.4;
		const parts: string[] = [];

		if (isHtml) {
			html(random, 2, parts);
		} else {
			parts.push(...tokens(random, MARKDOWN_TOKENS, 4));
		}

		const unit = parts.join('') || 'a';
		const { name, make } = shape(random, unit, isHtml);
		const n = Math.max(1, Math.round(SIZE / Math.max(1, make(1).length)));

		for (const [entryName, entry] of Object.entries(isHtml ? HTML_ENTRIES : MARKDOWN_ENTRIES)) {
			const small = time(entry, make(n));
			const large = time(entry, make(4 * n));

			if (!(large >= MIN_MS) || !(large / small > MAX_RATIO)) {
				continue;
			}

			let problem = `${entryName} on ${name}: ${ms(small)} → ${ms(large)}`;

			if (large > SLOW_MS) {
				problem += ' at n, 4n (16n skipped)';
			} else {
				// A pause or garbage collection can slow one run: confirm at a larger size.
				const larger = time(entry, make(16 * n));

				if (!(larger / large > CONFIRM_RATIO)) {
					continue;
				}

				problem += ` → ${ms(larger)} at n, 4n, 16n`;
			}

			const failure = { index, input: unit, options: { shape: name, entry: entryName, n }, problem };

			failures.push(failure);
			report(failure);
		}
	}

	return failures;
}
