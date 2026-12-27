import { MarkdownLanguage } from '@eslint/markdown';
import { parser } from './parser.ts';
import type { ParserOptions } from './parser.ts';
import type markdown from '@eslint/markdown';

export { parser } from './parser.ts';
export type { Parser, ParserOptions } from './parser.ts';

type MarkdownPlugin = typeof markdown;

// ESLint throws if a config has two different plugins with the same name, so each plugin has only one copy.
const copies = new WeakMap<MarkdownPlugin, MarkdownPlugin>();

class PicomarkLanguage extends MarkdownLanguage {
	mode: ParserOptions['mode'];

	constructor(mode: ParserOptions['mode']) {
		super({ mode });
		this.mode = mode;
	}

	override parse(...[file, context]: Parameters<MarkdownLanguage['parse']>): ReturnType<MarkdownLanguage['parse']> {
		return {
			ok: true,
			ast: parser.parse(file.body as string, {
				...context?.languageOptions,
				mode: this.mode,
			}),
		};
	}
}

/**
 * Returns a copy of the `@eslint/markdown` plugin that parses with picomark. Use it instead of the original plugin
 * everywhere in your ESLint config. It returns the same copy each time.
 *
 * ```ts
 * plugins: { markdown: withPicomark(markdown) }
 * ```
 */
export function withPicomark(plugin: MarkdownPlugin): MarkdownPlugin {
	const existing = copies.get(plugin);

	if (existing) {
		return existing;
	}

	const copy: MarkdownPlugin = {
		...plugin,
		// ESLint's cache depends on the version, so it has to change with the parser.
		meta: {
			...plugin.meta,
			version: `${plugin.meta.version}+picomark.${parser.meta.version}`,
		},
		languages: {
			commonmark: new PicomarkLanguage('commonmark'),
			gfm: new PicomarkLanguage('gfm'),
		},
	};

	// The configs contain the original plugin.
	const swap = <Config extends { plugins?: object }>(config: Config): Config =>
		config.plugins ? { ...config, plugins: { ...config.plugins, markdown: copy } } : config;

	copy.configs = Object.fromEntries(
		// Only the legacy config isn't an array.
		Object.entries(plugin.configs).map(([name, config]) => [
			name,
			Array.isArray(config) ? config.map(swap) : config,
		]),
	) as MarkdownPlugin['configs'];

	copies.set(plugin, copy);

	return copy;
}
