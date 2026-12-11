import { EQUALS_SIGN, NUMBER_SIGN } from '../common/chars.ts';
import { HEADING } from '../common/kinds.ts';
import { stripDefinitions } from './definition.ts';
import { MAX_HEADING_LEVEL, isSpace, skipRun, skipSpace, trimEnd } from './shared.ts';
import type { Blocks } from '../parse/block.ts';

export function atxHeadingStart(blocks: Blocks, parentDepth: number, first: number, end: number): boolean {
	const source = blocks.source;
	const stop = skipRun(source, first);

	if (stop - first > MAX_HEADING_LEVEL || (stop !== end && !isSpace(source.charCodeAt(stop)))) {
		return false;
	}

	blocks.close(parentDepth);

	const data = blocks.data;
	const heading = blocks.push(HEADING, first);

	data.setHeading(heading, stop - first);

	const content = skipSpace(source, stop);
	let tail = trimEnd(source, content, end);
	let hashes = tail;

	while (hashes > content && source.charCodeAt(hashes - 1) === NUMBER_SIGN) {
		hashes--;
	}

	// Closing `#`s need a space or tab before them.
	if (isSpace(source.charCodeAt(hashes - 1))) {
		tail = trimEnd(source, content, hashes);
	}

	data.extendText(heading, content, tail);

	if (blocks.tree) {
		data.setAnchors(heading, { anchors: [0, content] });
		data.setStop(heading, end);
	}

	blocks.clearBlank();
	blocks.close(blocks.stack.length - 1);

	return true;
}

export function isSetextUnderline(source: string, first: number, end: number): boolean {
	return skipSpace(source, skipRun(source, first)) === end;
}

// Returns false if the paragraph held only definitions, which leaves no heading.
export function setextHeading(blocks: Blocks, depth: number, code: number): boolean {
	const data = blocks.data;
	const paragraph = blocks.stack[depth - 1];

	stripDefinitions(blocks, paragraph);

	if (data.textLength(paragraph) === 0) {
		blocks.close(depth - 1);

		return false;
	}

	if (blocks.tree) {
		data.setStop(paragraph, blocks.end);
	}

	data.setHeading(paragraph, code === EQUALS_SIGN ? 1 : 2);
	blocks.close(depth - 1);

	return true;
}
