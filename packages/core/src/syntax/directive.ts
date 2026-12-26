import { DIRECTIVE, LABEL, PARAGRAPH } from '../common/kinds.ts';
import type { Blocks } from '../parse/block.ts';

// Opens a container directive on the current line, whose colons end at `colonsEnd`. `value` is its name and attributes as
// in Markdown, and `label` where the content between the brackets of its label starts and ends in the source.
//
// `@picomark/plugin-directives` calls this, once it has parsed the line.
export function openDirective(
	blocks: Blocks,
	parentDepth: number,
	colonsEnd: number,
	value: string,
	label: [from: number, to: number] | undefined,
): void {
	const { data, source, first } = blocks;

	blocks.close(parentDepth);

	const block = blocks.push(DIRECTIVE, first);

	data.setFence(block, source.charCodeAt(first), colonsEnd - first, blocks.firstCol - blocks.col, value);
	blocks.directives.push(blocks.stack.length - 1);
	// TODO(0.6.0): remove. `blocks` can be from another copy of core, and the one of `@picomark/core` 0.5.0 needs
	// this call.
	blocks.clearBlank();

	if (label === undefined) {
		return;
	}

	const [from, to] = label;
	const paragraph = data.add(PARAGRAPH, from - 1, block);

	data.extendText(paragraph, from, to);
	// TODO(0.6.0): pass only the array. The `BlockData` of `@picomark/core` 0.5.0 needs the object.
	data.setAnchors(paragraph, { anchors: [0, from] });
	data.setStop(paragraph, to + 1);
	data.setFlag(paragraph, LABEL);
	data.close(paragraph);
}
