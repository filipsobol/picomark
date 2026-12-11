import { RULE } from '../common/kinds.ts';
import { MIN_RULE_MARKERS, skipSpace } from './shared.ts';
import type { Blocks } from '../parse/block.ts';

export function thematicBreakStart(
	blocks: Blocks,
	parentDepth: number,
	first: number,
	end: number,
	code: number,
): boolean {
	// The rest of a run that failed to make a thematic break can't make one either.
	if (first < blocks.failedRuleEnd) {
		return false;
	}

	const source = blocks.source;
	let count = 1;
	let stop = skipSpace(source, first + 1);

	while (source.charCodeAt(stop) === code) {
		count++;
		stop = skipSpace(source, stop + 1);
	}

	if (count < MIN_RULE_MARKERS || stop !== end) {
		blocks.failedRuleEnd = stop;

		return false;
	}

	blocks.close(parentDepth);

	const rule = blocks.push(RULE, first);

	if (blocks.tree) {
		blocks.data.setStop(rule, end);
	}

	blocks.clearBlank();
	blocks.close(blocks.stack.length - 1);

	return true;
}
