import { attributeHtml } from '../common/attributes.ts';
import { describe } from '../common/describe.ts';
import { renderCodeSpanNode } from '../syntax/code-span.ts';
import { renderCodeNode } from '../syntax/code.ts';
import { FootnoteRefs, renderFootnoteReferenceNode, renderFootnoteSectionNode } from '../syntax/footnote.ts';
import { normalizeLabel, titleAttribute, unsafeUrl, urlHtml } from '../syntax/link.ts';
import { listAttributes } from '../syntax/list-item.ts';
import { htmlText, renderHtmlNode } from '../syntax/raw-html.ts';
import { escapeHtml, spaces } from '../syntax/shared.ts';
import { enterCell, enterRow, enterTable, exitCell, exitRow, exitTable } from '../syntax/table.ts';
import { TASK_ITEM_CLASS, rendered, taskInput } from '../syntax/task-list.ts';
import {
	QUOTE,
	LIST,
	ITEM,
	PARAGRAPH,
	HEADING,
	RULE,
	CODE,
	HTML,
	TABLE,
	ROW,
	CELL,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	EMPHASIS,
	STRONG,
	DELETE,
	INLINE_CODE,
	LINK,
	IMAGE,
	LINK_REF,
	IMAGE_REF,
	FOOTNOTE_REF,
	BREAK,
	INLINE_MATH,
	YAML,
	TOML,
	ORDERED,
	LOOSE,
	UNCHECKED,
	CHECKED,
	CLEAN,
	NO_ALT,
	TYPES,
	looseList,
} from '../tree/arena.ts';
import { renderPending } from '../tree/build.ts';
import { indexDefinitions } from '../tree/mdast.ts';
import { CLOSE_TAGS, InlineRenderer, OPEN_TAGS } from './inline.ts';
import type { AttributeValue } from '../common/attributes.ts';
import type { NodeSyntax, SyntaxKind } from '../common/syntax.ts';
import type { LiteOptions } from '../lite.ts';
import type { Tree } from '../tree/arena.ts';
import type { Document } from '../tree/build.ts';

// Each attribute that a syntax plugin writes (see `NodeSyntax`).
const ATTRIBUTE = / ([^=]+)="[^"]*"/g;
// For `data.hName` on breaks, rules and images.
const VOID_ELEMENTS = new Set([
	'area',
	'base',
	'basefont',
	'bgsound',
	'br',
	'col',
	'command',
	'embed',
	'frame',
	'hr',
	'image',
	'img',
	'input',
	'keygen',
	'link',
	'meta',
	'param',
	'source',
	'track',
	'wbr',
]);

// Renders a tree to the same HTML as the direct path renders from the parser.
export function renderTree(document: Document, options: LiteOptions | undefined): string {
	const html = new HtmlRenderer(document, options).render();

	document.tree.release();
	document.lazy?.blocks.release();

	return html;
}

export class HtmlRenderer {
	readonly tree: Tree;
	readonly document: Document;
	readonly tagFilter: boolean;
	readonly dangerous: boolean;
	html = '';
	// The number of cells written of each open row, as plugins can put a table with its own rows in a cell.
	readonly columns: number[] = [];
	// The checkbox of a task item, until its first paragraph takes it.
	#checkbox = '';
	readonly notes: FootnoteRefs;
	readonly #inline: InlineRenderer | undefined;
	// Normalized reference labels, as documents often reference the same label many times.
	readonly #keys = new Map<string, string>();
	// `data.hName` of nodes; plugins have run, so it no longer changes.
	readonly names: Map<number, string> | undefined;

	constructor(document: Document, options: LiteOptions | undefined) {
		this.tree = document.tree;
		this.document = document;
		this.tagFilter = options?.tagFilter ?? false;
		this.dangerous = options?.allowDangerousHtml === true;
		this.names = document.tree.hNames;

		// Edited definitions: pending content must resolve its references against the tree.
		if (document.stale) {
			document.lazy?.build(document.root);
			indexDefinitions(document);
		}

		const lazy = document.lazy;

		if (lazy !== undefined) {
			this.#inline = new InlineRenderer(lazy.inline.direct(), document.tree.budget, options);
		}

		this.notes = this.#inline?.notes ?? new FootnoteRefs(document.footnotes);
	}

	render(): string {
		this.children(this.document.root);

		return this.html + renderFootnoteSectionNode(this);
	}

	children(root: number): void {
		const tree = this.tree;
		let n = tree.first(root);

		while (n) {
			this.tree.budget.fit(this.html.length);

			if (this.#enter(n)) {
				const first = tree.first(n);

				if (first) {
					n = first;
					continue;
				}

				this.#exit(n);
			}

			while (n) {
				const next = tree.next(n);

				// A table's first child, row or not, makes up its head.
				if (next && !tree.prev(n) && tree.kind(tree.parent(n)) === TABLE) {
					this.html += '</thead>\n<tbody>\n';
				}

				if (next) {
					n = next;
					break;
				}

				n = tree.parent(n);

				if (n === root) {
					return;
				}

				this.#exit(n);
			}
		}
	}

	#renderSyntax(n: number, syntax: NodeSyntax): void {
		const [tag, attributes, content, end] = syntax.html(this.tree.value(n));
		const extra = this.tree.attributes?.get(n);

		// `content` starts with the `>` of the tag.
		this.html += this.open(
			n,
			'<' + tag + '>',
			// Without the attributes that another plugin set.
			extra === undefined
				? attributes
				: attributes.replace(ATTRIBUTE, (attribute, name: string) => (extra.has(name) ? '' : attribute)),
		);
		this.html += content.slice(1);
		this.children(n);
		this.html += this.close(n, end);
	}

	// Returns whether to render the children and call `exit`.
	#enter(n: number): boolean {
		const tree = this.tree;

		switch (tree.kind(n)) {
			case TEXT:
				this.html += this.wrap(n, tree.flags(n) & CLEAN ? tree.value(n) : escapeHtml(tree.value(n)));

				return false;
			case EMPHASIS:
			case STRONG:
			case DELETE:
				this.html += this.open(n, OPEN_TAGS[tree.kind(n) - EMPHASIS]);

				return true;
			case INLINE_CODE:
				this.html += renderCodeSpanNode(this, n);

				return false;
			case BREAK:
				this.html += this.#void(n, '<br />') + '\n';

				return false;
			case HTML:
				this.html += renderHtmlNode(this, n);

				return false;
			case LINK:
			case LINK_REF:
				this.html += this.#linkStart(n);

				return true;
			case IMAGE:
			case IMAGE_REF:
				this.html += this.#image(n);

				return false;
			case FOOTNOTE_REF:
				this.html += renderFootnoteReferenceNode(this, n);

				return false;
			case PARAGRAPH:
				this.html += this.#paragraphStart(n);
				this.html = renderPending(this.html, this.document, this.#inline, n);

				return true;
			case HEADING:
				this.html += this.open(n, '<h' + tree.flags(n) + '>');
				this.html = renderPending(this.html, this.document, this.#inline, n);

				return true;
			case QUOTE:
				this.html += this.open(n, '<blockquote>\n');

				return true;
			case LIST:
				this.html += this.#list(n);

				return true;
			case ITEM:
				this.html += this.#item(n);

				return true;
			case RULE:
				this.html += this.#void(n, '<hr />') + '\n';

				return false;
			case CODE:
				this.html += renderCodeNode(this, n);

				return false;
			case TABLE:
				enterTable(this, n);
				this.html = renderPending(this.html, this.document, this.#inline, n);

				return true;
			case ROW:
				enterRow(this, n);

				return true;
			case CELL:
				return enterCell(this, n);
			case FOOTNOTE:
			case DEFINITION:
			case YAML:
			case TOML:
				return false;
			default: {
				const syntax = tree.syntax?.[tree.kind(n) as SyntaxKind];

				if (syntax !== undefined) {
					this.#renderSyntax(n, syntax);

					return false;
				}

				throw new Error(
					`picomark: internal error, markdownToHtml can't handle a ${describe(TYPES[tree.kind(n)])} node here.`,
				);
			}
		}
	}

	// Unlike in remark-rehype, a reference without definition, which only plugins can make, renders as its text.
	#linkStart(n: number): string {
		const target = this.#target(n);

		return target ? this.open(n, '<a>', this.#destination(n, target, 'href', '')) : '';
	}

	#image(n: number): string {
		const target = this.#target(n);
		const alt = escapeHtml(this.#alt(n));

		if (!target) {
			return alt;
		}

		// Like remark-rehype, an image inserted without `alt` has no `alt` attribute.
		const altAttribute = this.tree.flags(n) & NO_ALT || this.sets(n, 'alt') ? '' : ' alt="' + alt + '"';

		return this.#void(n, '<img />', this.#destination(n, target, 'src', altAttribute));
	}

	#list(n: number): string {
		const tree = this.tree;
		let task = false;

		for (let item = tree.first(n); item && !task; item = tree.next(item)) {
			task = (tree.flags(item) & (UNCHECKED | CHECKED)) !== 0;
		}

		// For its items and their paragraphs.
		if (looseList(tree, n)) {
			tree.setFlags(n, tree.flags(n) | LOOSE);
		}

		const ordered = (tree.flags(n) & ORDERED) !== 0;

		return this.open(
			n,
			ordered ? '<ol>\n' : '<ul>\n',
			listAttributes(this.sets(n, 'start') ? undefined : tree.starts.get(n), task && !this.sets(n, 'class')),
		);
	}

	#item(n: number): string {
		const tree = this.tree;
		const state = tree.flags(n) & (UNCHECKED | CHECKED);
		const start = this.open(n, '<li>', state && !this.sets(n, 'class') ? TASK_ITEM_CLASS : '');
		const child = rendered(tree, tree.first(n));
		const loose = (tree.flags(tree.parent(n)) & LOOSE) !== 0;

		// Like remark-rehype, a task item that doesn't start with a paragraph gets one for its checkbox.
		if (state && !this.paragraph(child)) {
			const input = taskInput(state).trimEnd();

			if (loose) {
				return start + '\n<p>' + input + '</p>\n';
			}

			return start + (child ? input + '\n' : input);
		}

		if (state) {
			const input = taskInput(state);

			this.#checkbox = tree.first(child) || tree.pending(child) ? input : input.trimEnd();
		}

		return child && (loose || !this.paragraph(child)) ? start + '\n' : start;
	}

	#paragraphStart(n: number): string {
		const checkbox = this.#checkbox;

		this.#checkbox = '';

		return (this.#tight(n) ? '' : this.open(n, '<p>')) + checkbox;
	}

	#exit(n: number): void {
		const tree = this.tree;

		switch (tree.kind(n)) {
			case EMPHASIS:
			case STRONG:
			case DELETE:
				this.html += this.close(n, CLOSE_TAGS[tree.kind(n) - EMPHASIS]);
				break;
			case LINK:
			case LINK_REF:
				this.html += this.#target(n) ? this.close(n, '</a>') : '';
				break;
			case PARAGRAPH:
				if (!this.#tight(n)) {
					this.html += this.close(n, '</p>\n');
				} else if (rendered(tree, tree.next(n))) {
					this.html += '\n';
				}

				break;
			case HEADING:
				this.html += this.close(n, '</h' + tree.flags(n) + '>\n');
				break;
			case QUOTE:
				this.html += this.close(n, '</blockquote>\n');
				break;
			case LIST:
				this.html += this.close(n, tree.flags(n) & ORDERED ? '</ol>\n' : '</ul>\n');
				break;
			case ITEM:
				this.html += this.close(n, '</li>\n');
				break;
			case TABLE:
				exitTable(this, n);
				break;
			case ROW:
				exitRow(this, n);
				break;
			case CELL:
				exitCell(this, n);
				break;
		}
	}

	// A paragraph directly in an item of a tight list renders without `<p>`.
	#tight(n: number): boolean {
		const tree = this.tree;
		const parent = tree.parent(n);

		return tree.kind(parent) === ITEM && (tree.flags(tree.parent(parent)) & LOOSE) === 0 && this.paragraph(n);
	}

	// Whether `n` renders as a `p` element, which remark-rehype treats specially in list items and footnotes.
	paragraph(n: number): boolean {
		return this.tree.kind(n) === PARAGRAPH && (this.names === undefined || (this.names.get(n) ?? 'p') === 'p');
	}

	// The node holding the destination and title of a link or image, or 0 without one or with an unsafe URL.
	#target(n: number): number {
		const target = this.#resolve(n);

		return target && unsafeUrl(this.tree.value(target)) ? 0 : target;
	}

	#resolve(n: number): number {
		const kind = this.tree.kind(n);

		if (kind === LINK || kind === IMAGE) {
			return n;
		}

		const label = this.tree.label(n)!;
		let key = this.#keys.get(label);

		if (key === undefined) {
			this.#keys.set(label, (key = normalizeLabel(label)));
		}

		return this.document.definitions.get(key) ?? 0;
	}

	// The URL and title that a plugin replaced aren't written, as a reference would write its definition's again for
	// nothing.
	#destination(n: number, target: number, name: string, alt: string): string {
		const tree = this.tree;

		return (
			(this.sets(n, name) ? '' : ' ' + name + '="' + urlHtml(tree.value(target)) + '"') +
			alt +
			(this.sets(n, 'title') ? '' : titleAttribute(tree.extra(target)))
		);
	}

	// `start`, a start tag and what may follow it, with the built-in `attributes`, the ones that plugins set, and the
	// element named by `data.hName` if it's set. Callers leave out built-in attributes that a plugin `sets`.
	// Taking the whole literal, here and in `close`, avoids building tag strings while rendering.
	open(n: number, start: string, attributes = ''): string {
		const extra = this.tree.attributes?.get(n);
		const name = this.names?.get(n);

		if (extra === undefined && name === undefined && attributes === '') {
			return start;
		}

		const end = start.endsWith('/>') ? start.length - 3 : start.indexOf('>');

		return (
			(name === undefined ? start.slice(0, end) : '<' + name) +
			attributes +
			(extra === undefined ? '' : pluginAttributes(extra)) +
			start.slice(end)
		);
	}

	// Whether a plugin set the attribute `name`, which replaces the built-in one.
	sets(n: number, name: string): boolean {
		return this.tree.attributes?.get(n)?.has(name) ?? false;
	}

	// `end`, an end tag and what follows it, with the element named by `data.hName` if it's set.
	close(n: number, end: string): string {
		const name = this.names?.get(n);

		return name === undefined ? end : '</' + name + end.slice(end.indexOf('>'));
	}

	#void(n: number, start: string, attributes?: string): string {
		const name = this.names?.get(n);

		return this.open(n, name === undefined || VOID_ELEMENTS.has(name) ? start : `<${name}></${name}>`, attributes);
	}

	// Like remark-rehype, `data.hName` on a node without an element wraps its content in one.
	wrap(n: number, content: string): string {
		const name = this.names?.get(n);

		return name === undefined ? content : this.open(n, '<' + name + '>') + content + '</' + name + '>';
	}

	// Image descriptions render as plain text, as in the direct renderer.
	#alt(image: number): string {
		const tree = this.tree;
		let alt = '';

		for (let n = tree.first(image); n; n = tree.following(n, image, true)) {
			switch (tree.kind(n)) {
				case INLINE_CODE:
					alt += spaces(tree.value(n));
					break;
				case HTML:
					alt += this.dangerous ? tree.value(n) : htmlText(tree.value(n));
					break;
				case TEXT:
				case INLINE_MATH:
					alt += tree.value(n);
					break;
				case BREAK:
					alt += ' ';
					break;
				case FOOTNOTE_REF:
					renderFootnoteReferenceNode(this, n);
					break;
			}
		}

		return alt;
	}
}

function pluginAttributes(extra: Map<string, AttributeValue>): string {
	let result = '';

	for (const [name, value] of extra) {
		result += attributeHtml(name, value);
	}

	return result;
}
