import { DOLLAR_SIGN } from '../common/chars.ts';
import {
	CODE,
	DIRECTIVE,
	FENCE,
	FOOTNOTE,
	HEADING,
	HTML,
	ITEM,
	LIST,
	LOOSE,
	MATH,
	PARAGRAPH,
	QUOTE,
	RULE,
	TABLE,
	definitionKind,
} from '../common/kinds.ts';
import { ROOT_BLOCK, TASK } from '../parse/block-data.ts';
import { renderCode } from '../syntax/code.ts';
import { footnoteSection } from '../syntax/footnote.ts';
import { isOrdered, listAttributes } from '../syntax/list-item.ts';
import { renderHtml } from '../syntax/raw-html.ts';
import { renderTable } from '../syntax/table.ts';
import { TASK_ITEM_CLASS, taskInput } from '../syntax/task-list.ts';
import type { KindOf } from '../common/kinds.ts';
import type { Block, BlockData } from '../parse/block-data.ts';
import type { Blocks } from '../parse/block.ts';
import type { InlineRenderer } from './inline.ts';

// Separate from `Blocks`, so that entries without HTML output don't load it.

// Renders the blocks from `start` to `stop`, which must be siblings with their descendants.
// oxlint-disable-next-line max-lines-per-function -- one case per kind, which share the state of the loop.
export function renderBlocks(data: BlockData, inline: InlineRenderer, start: Block, stop: Block): string {
	let html = '';
	let next = start;
	const containers: Block[] = [];
	let end = ROOT_BLOCK;

	for (let block = start; block <= stop; block = next) {
		inline.budget.fit(html.length);

		while (end === block) {
			html += endTag(data, containers.pop()!);
			end = containers.length === 0 ? ROOT_BLOCK : data.end(containers[containers.length - 1]);
		}

		if (block === stop) {
			break;
		}

		next = data.next(block);

		const kind = data.kind(block);

		switch (kind) {
			case QUOTE:
				html += '<blockquote>\n';
				containers.push(block);
				end = data.end(block);
				break;
			case LIST: {
				const ordered = isOrdered(data.marker(block));

				html +=
					(ordered ? '<ol' : '<ul') +
					listAttributes(ordered ? data.count(block) : undefined, data.hasFlag(block, TASK)) +
					'>\n';
				containers.push(block);
				end = data.end(block);
				break;
			}
			case ITEM: {
				html += data.hasFlag(block, TASK) ? '<li' + TASK_ITEM_CLASS + '>' : '<li>';

				end = data.end(block);

				const child = rendered(data, next, end);

				if (
					child < end &&
					(data.hasFlag(containers[containers.length - 1], LOOSE) || data.kind(child) !== PARAGRAPH)
				) {
					html += '\n';
				}

				containers.push(block);
				break;
			}
			case PARAGRAPH: {
				const parent = containers.length === 0 ? ROOT_BLOCK : containers[containers.length - 1];
				const tight = data.kind(parent) === ITEM && !data.hasFlag(containers[containers.length - 2], LOOSE);

				html = inline.render(
					html + (tight ? '' : '<p>') + taskInput(data.marker(block)),
					data.inlineText(block),
				);

				if (!tight) {
					html += '</p>\n';
				} else if (rendered(data, next, end) < end) {
					html += '\n';
				}

				break;
			}
			case HEADING: {
				const depth = data.count(block);

				html = inline.render(html + `<h${depth}>`, data.inlineText(block)) + `</h${depth}>\n`;
				break;
			}
			case RULE:
				html += '<hr />\n';
				break;
			case FENCE:
			case CODE:
				html +=
					data.marker(block) === DOLLAR_SIGN
						? // Without the last line ending.
							'<' + inline.syntax![MATH]!.html(data.text(block).slice(0, -1)).join('')
						: renderCode(data.text(block), data.info(block));
				break;
			case HTML:
				html += renderHtml(inline, data.text(block), true);
				break;
			case TABLE:
				html = renderTable(inline, html + '<table>\n', data.text(block), data.info(block)) + '</table>\n';
				break;
			case DIRECTIVE: {
				const [tag, attributes, content, close] = inline.syntax![DIRECTIVE]!.html(data.info(block));
				const first = next;

				next = data.end(block);
				// Recursion is fine, as directives have a nesting limit.
				html += '<' + tag + attributes + content + renderBlocks(data, inline, first, next) + close;
				break;
			}
			case FOOTNOTE:
				// Definitions render at the end, in order of first reference.
				next = data.end(block);
				break;
			default:
				// Definitions render as nothing.
				kind satisfies KindOf<'root' | 'definition'>;
		}
	}

	return html;
}

function endTag(data: BlockData, container: Block): string {
	switch (data.kind(container)) {
		case QUOTE:
			return '</blockquote>\n';
		case ITEM:
			return '</li>\n';
		default:
			return isOrdered(data.marker(container)) ? '</ol>\n' : '</ul>\n';
	}
}

// Returns the first sibling from `block` on that renders in place, or `end`; footnote definitions render at the end.
function rendered(data: BlockData, block: Block, end: Block): Block {
	let sibling = block;

	while (sibling < end && definitionKind(data.kind(sibling))) {
		sibling = data.end(sibling);
	}

	return sibling;
}

export function renderFootnotes(blocks: Blocks, inline: InlineRenderer): string {
	const data = blocks.data;

	return footnoteSection(
		inline.notes,
		(key) => {
			const block = blocks.footnotes.get(key)!;

			return renderBlocks(data, inline, data.next(block), data.end(block));
		},
		(key) => {
			let last = data.last(blocks.footnotes.get(key)!);

			while (last !== 0 && definitionKind(data.kind(last))) {
				last = data.prev(last);
			}

			return last !== 0 && data.kind(last) === PARAGRAPH;
		},
		inline.budget,
	);
}
