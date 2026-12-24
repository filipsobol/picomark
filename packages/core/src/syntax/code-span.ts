import { LINE_FEED, SPACE } from '../common/chars.ts';
import { RUN } from '../parse/inline-scan.ts';
import { escapeHtml, skipRun, spaces } from './shared.ts';
import type { InlineScan } from '../parse/inline-scan.ts';
import type { Inline } from '../parse/inline.ts';
import type { HtmlRenderer } from '../render/tree.ts';

const CHANGED = /[\0\n"&<>]/;

// Returns the start of the run of `size` `marker`s, backticks or dollar signs, that closes a span opened before `start`,
// or -1. The first scan that finds none records the last run of each size from `start` on, so later ones that would fail
// return at once, and spans stay linear. Spans start in order, so the record covers every later `start`.
function codeEnd(scan: InlineScan, text: string, start: number, marker: string, size: number): number {
	if (scan.runs !== undefined && (scan.runs.get(marker + size) ?? -1) < start) {
		return -1;
	}

	const run = nextRun(text, start, marker, size, undefined);

	if (run === -1 && scan.runs === undefined) {
		scan.runs = new Map();
		nextRun(text, start, '`', -1, scan.runs);
		nextRun(text, start, '$', -1, scan.runs);
	}

	return run;
}

function nextRun(
	text: string,
	start: number,
	marker: string,
	size: number,
	runs: Map<string, number> | undefined,
): number {
	let i = start;

	while ((i = text.indexOf(marker, i)) !== -1) {
		const run = i;

		i = skipRun(text, run);
		runs?.set(marker + (i - run), run);

		if (i - run === size) {
			return run;
		}
	}

	return -1;
}

function lineSpace(code: number): boolean {
	return code === SPACE || code === LINE_FEED;
}

// Returns the end of the span and stores its value in `scan.code`. An unmatched run ends at `i` and has no value.
// Also for inline math, which differs only in its marker.
export function scanCodeSpan(scan: InlineScan, text: string, start: number): number {
	const i = skipRun(text, start);
	const size = i - start;
	const close = codeEnd(scan, text, i, text[start], size);

	if (close < 0) {
		scan.code = undefined;

		return i;
	}

	let value = text.slice(i, close);

	if (lineSpace(value.charCodeAt(0)) && lineSpace(value.charCodeAt(value.length - 1)) && /[^ \n]/.test(value)) {
		value = value.slice(1, -1);
	}

	scan.code = value;

	return close + size;
}

export function parseCodeSpan(inline: Inline, text: string, start: number, kind: number): number {
	const end = scanCodeSpan(inline.scan, text, start);
	const value = inline.scan.code;

	if (value === undefined) {
		inline.slot(RUN, start, end);
	} else {
		// `escapeHtml` does this without a tree.
		inline.leaf(kind, start, end, inline.tree ? value.replaceAll('\0', '\uFFFD') : value);
	}

	return end;
}

export function renderCodeSpan(value: string, alt: number): string {
	const code = CHANGED.test(value) ? escapeHtml(value.replaceAll('\n', ' ')) : value;

	return alt === 0 ? '<code>' + code + '</code>' : code;
}

export function renderCodeSpanNode(renderer: HtmlRenderer, n: number): string {
	return renderer.open(n, '<code>') + escapeHtml(spaces(renderer.tree.value(n))) + renderer.close(n, '</code>');
}
