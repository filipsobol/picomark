import { CARRIAGE_RETURN, LINE_FEED, REVERSE_SOLIDUS, VERTICAL_LINE } from '../common/chars.ts';
import { trimShared } from '../parse/inline-delimiters.ts';
import { CLOSE_NODE, DELIMITER, LEAF, OPEN_NODE, RUN, VALUE } from '../parse/inline-scan.ts';
import { sourceOffset } from '../syntax/shared.ts';
import { CLEAN, TEXT } from './arena.ts';
import type { Inline } from '../parse/inline.ts';
import type { Anchors } from '../syntax/shared.ts';
import type { Tree } from './arena.ts';

// Adjacent text slots join into one text node.
export class InlineBuilder {
	private readonly inline: Inline;
	private readonly tree: Tree;

	private textFrom = -1;
	private textTo = 0;
	private value = '';
	private clean = true;

	constructor(inline: Inline) {
		this.inline = inline;
		this.tree = inline.tree!;
	}

	// Adds the inline nodes of `text`, trimmed by `trimInline`, to `parent`. `block` and `base` map offsets in `text` to
	// the source.
	build(text: string, parent: number, block: Anchors, base: number): void {
		const inline = this.inline;

		inline.block = block;
		inline.base = base;
		inline.collect(text);
		this.finish(text, parent);
		trimShared();
	}

	private src(offset: number): number {
		return sourceOffset(this.inline.block, this.inline.base + offset);
	}

	// The source offset after the character before `offset`, which may be a CRLF line ending.
	private srcEnd(offset: number): number {
		const source = this.tree.source;
		const at = sourceOffset(this.inline.block, this.inline.base + offset - 1);

		return at + (source.charCodeAt(at) === CARRIAGE_RETURN && source.charCodeAt(at + 1) === LINE_FEED ? 2 : 1);
	}

	private piece(text: string, from: number, to: number, value: string | null, clean: boolean): void {
		if (from === to) {
			return;
		}

		if (this.textFrom < 0) {
			this.textFrom = from;
		}

		this.textTo = to;
		this.value += value ?? text.slice(from, to);
		this.clean &&= clean;
	}

	private flush(parent: number): void {
		if (this.textFrom < 0) {
			return;
		}

		const tree = this.tree;
		const end = this.srcEnd(this.textTo);
		let start = this.src(this.textFrom);

		// In table cells, `\|` is already unescaped, but text starting with it starts at its backslash.
		if (tree.source.charCodeAt(start) === VERTICAL_LINE && tree.source.charCodeAt(start - 1) === REVERSE_SOLIDUS) {
			start--;
		}

		const n = tree.make(TEXT, this.clean ? CLEAN : 0, this.value, null, null, start, end);

		tree.append(parent, n);

		this.textFrom = -1;
		this.value = '';
		this.clean = true;
	}

	private finish(text: string, root: number): void {
		const tree = this.tree;
		const inline = this.inline;
		const delimiters = inline.delimiters;
		const parents = [root];
		let parent = root;

		for (let slot = 0; slot < inline.slots; slot++) {
			const closeCount = inline.closeCount[slot];

			if (closeCount !== 0) {
				this.flush(parent);

				for (let i = closeCount; i > 0; i--) {
					parents.pop();
				}

				parent = parents[parents.length - 1];
			}

			const from = inline.from[slot];
			const to = inline.to[slot];

			switch (inline.slotKind[slot]) {
				case RUN:
					this.piece(text, from, to, null, true);
					break;
				case VALUE:
					this.piece(text, from, to, inline.value[slot], false);
					break;
				case DELIMITER: {
					const id = inline.delimiterOf[slot];

					this.piece(text, from + delimiters.closeUsed[id], to - delimiters.openUsed[id], null, true);
					break;
				}
				case LEAF:
					this.flush(parent);
					tree.append(parent, this.node(slot, 0, null));
					break;
				case OPEN_NODE: {
					this.flush(parent);

					const n = this.node(slot, inline.nodeFlags[slot], inline.extra[slot]);

					tree.append(parent, n);
					parents.push((parent = n));
					break;
				}
				case CLOSE_NODE:
					this.flush(parent);
					parents.pop();
					parent = parents[parents.length - 1];
					break;
			}

			if (inline.lastOpen[slot] !== 0) {
				this.flush(parent);

				for (let m = inline.lastOpen[slot]; m !== 0; m = inline.matchOlder[m]) {
					const start = this.src(inline.matchStart[m]);
					const n = tree.makeNode(inline.matchKind[m], 0, start, this.srcEnd(inline.matchEnd[m]));

					tree.append(parent, n);
					parents.push((parent = n));
				}
			}
		}

		this.flush(parent);
	}

	private node(slot: number, flags: number, extra: string | null): number {
		const inline = this.inline;

		return this.tree.make(
			inline.nodeKind[slot],
			flags,
			inline.value[slot],
			extra,
			inline.label[slot],
			this.src(inline.from[slot]),
			this.srcEnd(inline.to[slot]),
		);
	}
}
