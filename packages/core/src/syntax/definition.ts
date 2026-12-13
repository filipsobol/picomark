import { COLON, LEFT_SQUARE_BRACKET, LINE_FEED } from '../common/chars.ts';
import { unescapeMarkdown } from './character-reference.ts';
import { destination, destinationEnd, linkLabel, normalizeLabel, titleEnd } from './link.ts';
import { skipLineSpace, skipSpace } from './shared.ts';
import type { Block } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { Reference } from './link.ts';

type DefinitionFields = {
	label: string;
	key: string;
	url: string;
	title: string | null;
	end: number;
};

function definition(text: string, start: number, refs: Map<string, Reference>): DefinitionFields | undefined {
	if (text.charCodeAt(start) !== LEFT_SQUARE_BRACKET) {
		return undefined;
	}

	const labelEnd = linkLabel(text, start);

	if (labelEnd === -1 || text.charCodeAt(labelEnd) !== COLON) {
		return undefined;
	}

	const label = text.slice(start + 1, labelEnd - 1);
	const key = normalizeLabel(label);

	if (key.length === 0) {
		return undefined;
	}

	const first = skipLineSpace(text, labelEnd + 1);
	const dest = destinationEnd(text, first);

	if (dest === -1) {
		return undefined;
	}

	const lineEnd = skipSpace(text, dest);
	const destEndsLine = lineEnd === text.length || text.charCodeAt(lineEnd) === LINE_FEED;
	let end = lineEnd;
	let title: string | null = null;
	const titleStart = skipLineSpace(text, dest);

	if (titleStart !== dest) {
		const close = titleEnd(text, titleStart);

		if (close !== -1) {
			const titleLineEnd = skipSpace(text, close);

			if (titleLineEnd === text.length || text.charCodeAt(titleLineEnd) === LINE_FEED) {
				title = unescapeMarkdown(text.slice(titleStart + 1, close - 1));
				end = titleLineEnd;
			}
		}
	}

	if (title === null && !destEndsLine) {
		return undefined;
	}

	const url = destination(text, first, dest);

	if (!refs.has(key)) {
		refs.set(key, { destination: url, title });
	}

	return { label, key, url, title, end };
}

export function stripDefinitions(blocks: Blocks, block: Block): void {
	if (!blocks.data.startsWith(block, LEFT_SQUARE_BRACKET)) {
		return;
	}

	const data = blocks.data;
	const text = data.text(block);
	let start = 0;

	while (start < text.length) {
		const found = definition(text, start, blocks.refs);

		if (!found) {
			break;
		}

		blocks.tree?.define(blocks, { block, start, ...found });
		start = Math.min(found.end + 1, text.length);
	}

	if (!start) {
		return;
	}

	data.cutText(block, start, text.length);
	blocks.tree?.cutDefinitions(blocks, block, text, start);
}
