import { LINE_FEED, SPACE } from '../common/chars.ts';
import { INLINE_CODE } from '../common/kinds.ts';
import { RUN } from '../parse/inline-scan.ts';
import { escapeHtml, skipRun, spaces } from './shared.ts';
import type { InlineScan } from '../parse/inline-scan.ts';
import type { Inline } from '../parse/inline.ts';
import type { HtmlRenderer } from '../render/tree.ts';

const CHANGED = /[\0\n"&<>]/;

// Returns the start of the backtick run of `size` that closes a code span opened before `start`, or -1. The first scan
// that finds none records the last run of each size from `start` on, so later ones that would fail return at once,
// and spans stay linear. Spans start in order, so the record covers every later `start`.
function codeEnd(scan: InlineScan, text: string, start: number, size: number): number {
	if (scan.ticks !== undefined && (scan.ticks.get(size) ?? -1) < start) {
		return -1;
	}

	const run = nextRun(text, start, size, undefined);

	if (run === -1 && scan.ticks === undefined) {
		scan.ticks = new Map();
		nextRun(text, start, -1, scan.ticks);
	}

	return run;
}

function nextRun(text: string, start: number, size: number, ticks: Map<number, number> | undefined): number {
	let i = start;

	while ((i = text.indexOf('`', i)) !== -1) {
		const run = i;

		i = skipRun(text, run);
		ticks?.set(i - run, run);

		if (i - run === size) {
			return run;
		}
	}

	return -1;
}

function lineSpace(code: number): boolean {
	return code === SPACE || code === LINE_FEED;
}

export function parseCodeSpan(inline: Inline, text: string, start: number): number {
	const i = skipRun(text, start);
	const size = i - start;
	const close = codeEnd(inline.scan, text, i, size);

	if (close < 0) {
		inline.slot(RUN, start, i);

		return i;
	}

	let value = text.slice(i, close);

	if (lineSpace(value.charCodeAt(0)) && lineSpace(value.charCodeAt(value.length - 1)) && /[^ \n]/.test(value)) {
		value = value.slice(1, -1);
	}

	// `escapeHtml` does this without a tree.
	inline.leaf(INLINE_CODE, start, close + size, inline.tree ? value.replaceAll('\0', '\uFFFD') : value);

	return close + size;
}

export function renderCodeSpan(value: string, alt: number): string {
	const code = CHANGED.test(value) ? escapeHtml(value.replaceAll('\n', ' ')) : value;

	return alt === 0 ? '<code>' + code + '</code>' : code;
}

export function renderCodeSpanNode(renderer: HtmlRenderer, n: number): string {
	return (
		renderer.open(n, 'code', '') + '>' + escapeHtml(spaces(renderer.tree.value(n))) + renderer.close(n, '</code>')
	);
}
