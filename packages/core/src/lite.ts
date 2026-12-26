import { Budget } from './common/budget.ts';
import { ROOT_BLOCK } from './parse/block-data.ts';
import { Blocks } from './parse/block.ts';
import { scanFrontmatter } from './parse/frontmatter.ts';
import { Inline } from './parse/inline.ts';
import { renderBlocks, renderFootnotes } from './render/blocks.ts';
import { InlineRenderer } from './render/inline.ts';
import { setEntityDecoder } from './syntax/character-reference.ts';
import { cleanSource } from './syntax/shared.ts';
import type { Syntax } from './common/syntax.ts';
import type { EntityDecoder } from './syntax/character-reference.ts';

export type { Syntax } from './common/syntax.ts';

export type SyntaxOptions = {
	/**
	 * GitHub Flavored Markdown: tables, task lists, strikethrough, literal autolinks (bare URLs and `www.`) and
	 * footnotes. Default: `true`.
	 */
	gfm?: boolean;

	/**
	 * Recognizes YAML (`---`) and TOML (`+++`) frontmatter at the start, as a `yaml` or `toml` node. `markdownToHtml`
	 * leaves it out of the HTML, and `markdownToMarkdown` writes it back. Default: `true`.
	 */
	frontmatter?: boolean;

	/**
	 * Turns soft line breaks in text into `<br />`, as in GitHub comments. Code, raw HTML and image alt text stay as
	 * written, and so does a line ending written as a character reference, such as `&#10;`. Default: `false`.
	 */
	breaks?: boolean;

	/**
	 * Syntax beyond CommonMark and GFM, such as `math()` of `@picomark/plugin-math`. Default: none.
	 */
	syntax?: readonly Syntax[];
};

/** Options of `markdownToHtml` from `/lite`. */
export type LiteOptions = SyntaxOptions & {
	/**
	 * GFM's tag filter: escapes `<script>`, `<style>`, `<iframe>` and a few other raw HTML tags. It isn't a sanitizer,
	 * and only matters with `allowDangerousHtml` or for HTML from plugins. Default: `false`.
	 */
	tagFilter?: boolean;

	/**
	 * Keeps raw HTML and comments as the Markdown has them. Only turn it on for Markdown you trust, or sanitize the
	 * output. By default, raw HTML shows as text, except for `<br>`, and comments are left out. Default: `false`.
	 */
	allowDangerousHtml?: boolean;
};

export function markdownToHtml(markdown: string, options: LiteOptions | undefined, decode: EntityDecoder): string {
	setEntityDecoder(decode);

	// Without carriage returns, the parser takes its fast paths.
	const source = cleanSource(markdown.includes('\r') ? markdown.replaceAll(/\r\n?/g, '\n') : markdown);
	const budget = new Budget(markdown.length);
	const blocks = new Blocks(source, options);

	blocks.parse((options?.frontmatter ?? true) ? (scanFrontmatter(source)?.content ?? 0) : 0);

	const inline = new InlineRenderer(new Inline(blocks), budget, options);
	let html = renderBlocks(blocks.data, inline, blocks.data.next(ROOT_BLOCK), blocks.data.size);

	if (blocks.footnotes.size !== 0) {
		html += renderFootnotes(blocks, inline);
	}

	blocks.data.release();

	return budget.check(html);
}
