import { CARRIAGE_RETURN, LINE_FEED, REVERSE_SOLIDUS, VERTICAL_LINE } from '../common/chars.ts';
import {
	closeCount,
	lastOpen,
	matchEnd,
	matchKind,
	matchOlder,
	matchStart,
	nodeFlags,
	nodeKind,
	slotFrom,
	slotKind,
	slotTo,
	trimShared,
} from '../parse/inline-delimiters.ts';
import { CLOSE_NODE, DELIMITER, LEAF, OPEN_NODE, RUN, VALUE } from '../parse/inline-scan.ts';
import { sourceOffset } from '../syntax/shared.ts';
import { CLEAN, TEXT } from './arena.ts';
import type { Inline } from '../parse/inline.ts';
import type { Anchors } from '../syntax/shared.ts';
import type { Kind, Tree } from './arena.ts';

// Adjacent text slots join into one text node.
export class InlineBuilder {
	readonly #inline: Inline;
	readonly #tree: Tree;

	#block: Anchors = [];
	#base = 0;
	#textFrom = -1;
	#textTo = 0;
	#value = '';
	#clean = true;

	constructor(inline: Inline) {
		this.#inline = inline;
		this.#tree = inline.tree!;
	}

	// Adds the inline nodes of `text`, trimmed by `trimInline`, to `parent`. `block` and `base` map offsets in `text` to
	// the source.
	build(text: string, parent: number, block: Anchors, base: number): void {
		this.#block = block;
		this.#base = base;
		this.#inline.collect(text);
		this.#finish(text, parent);
		trimShared();
	}

	// For rendering the content that's left without nodes. Nothing can be built afterwards.
	direct(): Inline {
		this.#inline.tree = undefined;

		return this.#inline;
	}

	#src(offset: number): number {
		return sourceOffset(this.#block, this.#base + offset);
	}

	// The source offset after the character before `offset`, which may be a CRLF line ending.
	#srcEnd(offset: number): number {
		const source = this.#tree.source;
		const at = sourceOffset(this.#block, this.#base + offset - 1);

		return at + (source.charCodeAt(at) === CARRIAGE_RETURN && source.charCodeAt(at + 1) === LINE_FEED ? 2 : 1);
	}

	#piece(text: string, from: number, to: number, value?: string): void {
		if (from === to) {
			return;
		}

		if (this.#textFrom < 0) {
			this.#textFrom = from;
		}

		this.#textTo = to;
		this.#value += value ?? text.slice(from, to);
		this.#clean &&= value === undefined;
	}

	#flush(parent: number): void {
		if (this.#textFrom < 0) {
			return;
		}

		const tree = this.#tree;
		const end = this.#srcEnd(this.#textTo);
		let start = this.#src(this.#textFrom);

		// In table cells, `\|` is already unescaped, but text starting with it starts at its backslash.
		if (tree.source.charCodeAt(start) === VERTICAL_LINE && tree.source.charCodeAt(start - 1) === REVERSE_SOLIDUS) {
			start--;
		}

		const n = tree.make(TEXT, this.#clean ? CLEAN : 0, this.#value, null, null, start, end);

		tree.append(parent, n);

		this.#textFrom = -1;
		this.#value = '';
		this.#clean = true;
	}

	#finish(text: string, root: number): void {
		const tree = this.#tree;
		const inline = this.#inline;
		let parent = root;

		for (let slot = 0; slot < inline.slots; slot++) {
			if (closeCount[slot] !== 0) {
				this.#flush(parent);

				for (let i = closeCount[slot]; i > 0; i--) {
					parent = tree.parent(parent);
				}
			}

			const from = slotFrom[slot];
			const to = slotTo[slot];

			switch (slotKind[slot]) {
				case RUN:
				case DELIMITER:
					this.#piece(text, from, to);
					break;
				case VALUE:
					this.#piece(text, from, to, inline.value[slot]);
					break;
				case LEAF:
					this.#flush(parent);
					tree.append(parent, this.#node(slot, 0, inline.value[slot], null));
					break;
				case OPEN_NODE: {
					this.#flush(parent);

					const link = inline.links[slot];
					const n = this.#node(slot, nodeFlags[slot], link?.destination ?? '', link?.title ?? null);

					tree.append(parent, n);
					parent = n;
					break;
				}
				case CLOSE_NODE:
					this.#flush(parent);
					parent = tree.parent(parent);
					break;
			}

			if (lastOpen[slot] !== 0) {
				this.#flush(parent);

				for (let m = lastOpen[slot]; m !== 0; m = matchOlder[m]) {
					const start = this.#src(matchStart[m]);
					const n = tree.makeNode(matchKind[m] as Kind, 0, start, this.#srcEnd(matchEnd[m]));

					tree.append(parent, n);
					parent = n;
				}
			}
		}

		this.#flush(parent);
	}

	#node(slot: number, flags: number, value: string, extra: string | null): number {
		const inline = this.#inline;

		return this.#tree.make(
			nodeKind[slot] as Kind,
			flags,
			value,
			extra,
			inline.label[slot],
			this.#src(slotFrom[slot]),
			this.#srcEnd(slotTo[slot]),
		);
	}
}
