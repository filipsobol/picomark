import { DOLLAR_SIGN, TILDE } from '../common/chars.ts';
import { FENCE, MATH, NEWLINE } from '../common/kinds.ts';
import { unescapeMarkdown } from './character-reference.ts';
import { MIN_FENCE_LENGTH, MIN_MATH_FENCE_LENGTH, escapeHtml, skipRun, skipSpace } from './shared.ts';
import type { Block } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { HtmlRenderer } from '../render/tree.ts';

// The language of a code block: its info string up to the first whitespace, as cmark and GitHub split it.
export function firstWord(info: string): string {
	const end = info.search(/[\t-\r ]/);

	return end === -1 ? info : info.slice(0, end);
}

function trimStart(value: string): string {
	return value.replace(/^[\t-\r ]+/, '');
}

export function fenceStart(blocks: Blocks, parentDepth: number, first: number, end: number, code: number): boolean {
	const source = blocks.source;
	const stop = skipRun(source, first);
	const math = code === DOLLAR_SIGN;

	if (stop - first < (math ? MIN_MATH_FENCE_LENGTH : MIN_FENCE_LENGTH) || (math && !blocks.syntax?.[MATH])) {
		return false;
	}

	const info = source.slice(stop, end);

	if (code !== TILDE && info.includes(source[first])) {
		return false;
	}

	blocks.close(parentDepth);

	const fence = blocks.push(FENCE, first);
	const indent = blocks.firstCol - blocks.col;

	// Character references may add whitespace at the start.
	blocks.data.setFence(fence, code, stop - first, indent, trimStart(unescapeMarkdown(info)));
	blocks.clearBlank();

	return true;
}

export function isFenceEnd(blocks: Blocks, fence: Block): boolean {
	const source = blocks.source;
	const first = blocks.first;

	if (source.charCodeAt(first) !== blocks.data.marker(fence)) {
		return false;
	}

	const stop = skipRun(source, first);

	return stop - first >= blocks.data.fenceLength(fence) && skipSpace(source, stop) === blocks.end;
}

// Like remark-rehype, the class ends at any whitespace, not only ASCII.
function languageClass(lang: string): string {
	const end = lang.search(/\s/);

	return ' class="language-' + escapeHtml(end === -1 ? lang : lang.slice(0, end)) + '"';
}

export function renderCode(text: string, info: string): string {
	const lang = firstWord(info);

	return (lang ? '<pre><code' + languageClass(lang) + '>' : '<pre><code>') + escapeHtml(text) + '</code></pre>\n';
}

export function renderCodeNode(renderer: HtmlRenderer, n: number): string {
	const tree = renderer.tree;
	const lang = tree.extra(n);

	return (
		'<pre>' +
		renderer.open(n, '<code>', lang && !renderer.sets(n, 'class') ? languageClass(lang) : '') +
		escapeHtml(tree.value(n)) +
		(tree.flags(n) & NEWLINE ? '\n' : '') +
		renderer.close(n, '</code></pre>\n')
	);
}

// Like GitHub and cmark, the info string is decoded before it is split into language and meta. Like remark, the meta
// keeps the line's trailing whitespace.
export function fenceMeta(info: string, lang: string): string | null {
	return trimStart(info.slice(lang.length)) || null;
}
