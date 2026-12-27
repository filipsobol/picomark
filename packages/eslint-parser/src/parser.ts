import { frontmatter, markdownToMdast } from '@picomark/node';
import { math } from '@picomark/plugin-math';
import packageJson from '../package.json' with { type: 'json' };
import { restoreLineEndings } from './line-endings.ts';
import type { MarkdownLanguage } from '@eslint/markdown';

type Root = Extract<ReturnType<MarkdownLanguage['parse']>, { ok: true }>['ast'];

/** The language options of `@eslint/markdown`, and the `mode` that its language sets. */
export type ParserOptions = {
	mode: 'commonmark' | 'gfm';
	/** The only kind of frontmatter to recognize. Default: `false` */
	frontmatter?: false | 'yaml' | 'toml' | 'json';
	/** Recognizes `$…$` and `$$` blocks. Default: `false` */
	math?: boolean;
};

/** A parser for `@eslint/markdown` that returns the same mdast tree as its own parser, apart from rare differences. */
export type Parser = {
	meta: { name: string; version: string };
	parse: (text: string, options: ParserOptions) => Root;
};

const MATH = [math()];

/** The parser in the shape of https://github.com/eslint/rfcs/pull/152. Until ESLint supports it, use `withPicomark`. */
export const parser: Parser = {
	meta: {
		name: packageJson.name,
		version: packageJson.version,
	},
	parse(text, options) {
		// JSON frontmatter is between `---` lines, like YAML.
		const kind = options.frontmatter === 'json' ? 'yaml' : options.frontmatter;
		const hasFrontmatter = Boolean(kind) && frontmatter(text)?.kind === kind;
		const root = markdownToMdast(text, {
			gfm: options.mode === 'gfm',
			frontmatter: hasFrontmatter,
			syntax: options.math ? MATH : [],
		});

		restoreLineEndings(root, text);

		if (hasFrontmatter) {
			root.children[0].type = options.frontmatter as string;
		}

		return root as Root;
	},
};
