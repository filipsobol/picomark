import { nextLineStart, withoutBom } from '../syntax/shared.ts';

// Frontmatter like micromark-extension-frontmatter: a `---` (YAML) or `+++` (TOML) line at the very start of the document,
// optionally followed by spaces or tabs, up to the next line that is the same fence. Unclosed fences aren't frontmatter.
type Matter = Frontmatter & {
	// The end of the closing fence line, before its line ending.
	end: number;
	// Where Markdown content starts: after the closing fence's line ending.
	content: number;
};

/** Frontmatter that `frontmatter()` found: its kind and its raw, unparsed value. */
export type Frontmatter = { kind: 'yaml' | 'toml'; value: string };

// The fences and the value between them, without the line ending before the closing fence. The fences of an empty value
// may share one line ending, so the group is optional. It and the value are lazy, to stop at the first closing fence.
const FRONTMATTER = /^(---|\+\+\+)[ \t]*(?:\r\n?|\n)(?:([^]*?)(?:\r\n?|\n))??\1[ \t]*(?=[\r\n]|$)/;

export function scanFrontmatter(source: string): Matter | null {
	// Saves compiling the regex for the many documents without frontmatter.
	if (!source.startsWith('---') && !source.startsWith('+++')) {
		return null;
	}

	const match = FRONTMATTER.exec(source);

	if (match === null) {
		return null;
	}

	const [{ length: end }, fence, value = ''] = match;

	return {
		kind: fence === '---' ? 'yaml' : 'toml',
		value: value.replaceAll('\0', '\uFFFD').replaceAll(/\r\n?/g, '\n'),
		end,
		content: end === source.length ? end : nextLineStart(source, end),
	};
}

/**
 * Returns the YAML (`---`) or TOML (`+++`) frontmatter at the start of `markdown` as raw text, so you can parse it with
 * the library you prefer, or `null` if there's none.
 *
 * ```ts
 * frontmatter('---\ntitle: Hello\n---\n# Hello'); // { kind: 'yaml', value: 'title: Hello' }
 * ```
 */
export function frontmatter(markdown: string): Frontmatter | null {
	const matter = scanFrontmatter(withoutBom(markdown));

	return matter && { kind: matter.kind, value: matter.value };
}
