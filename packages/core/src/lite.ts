import { Budget } from './common/budget.ts';
import { ROOT_BLOCK } from './parse/block-data.ts';
import { Blocks } from './parse/block.ts';
import { scanFrontmatter } from './parse/frontmatter.ts';
import { Inline } from './parse/inline.ts';
import { renderBlocks } from './render/blocks.ts';
import { InlineRenderer } from './render/inline.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { renderFootnotes } from './syntax/footnote.ts';
import { withoutBom } from './syntax/shared.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';

export type SyntaxOptions = {
	/**
	 * GitHub Flavored Markdown: tables, task lists, strikethrough, literal autolinks (bare URLs and `www.`) and
	 * footnotes. Default: `true`.
	 */
	gfm?: boolean;
	/**
	 * Recognizes YAML (`---`) and TOML (`+++`) frontmatter at the start, as a `yaml` or `toml` node. `toHtml` leaves it
	 * out of the HTML, and `toMarkdown` writes it back. Default: `true`.
	 */
	frontmatter?: boolean;
};

/** Options of `toHtml` from `/lite`. */
export type LiteOptions = SyntaxOptions & {
	/**
	 * GFM's tag filter: escapes `<script>`, `<style>`, `<iframe>` and a few other raw HTML tags. It isn't a sanitizer.
	 * Default: `false`.
	 */
	tagFilter?: boolean;
};

export function toHtml(markdown: string, options: LiteOptions | undefined, decode: EntityDecoder): string {
	setEntityDecoder(decode);

	const gfm = options?.gfm ?? true;
	const source = withoutBom(markdown);
	const budget = new Budget(markdown.length);
	const blocks = new Blocks(source, gfm);

	blocks.parse((options?.frontmatter ?? true) ? (scanFrontmatter(source)?.content ?? 0) : 0);

	const inline = new InlineRenderer(new Inline(blocks), options?.tagFilter ?? false, budget);
	let html = renderBlocks(blocks.data, inline, blocks.data.next(ROOT_BLOCK), blocks.data.size);

	if (blocks.footnotes.size !== 0) {
		html += renderFootnotes(blocks, inline);
	}

	blocks.data.release();

	return budget.check(html);
}
