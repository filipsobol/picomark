import tailwindcss from '@tailwindcss/vite';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import javascript from 'shiki/langs/javascript.mjs';
import shell from 'shiki/langs/shellscript.mjs';
import typescript from 'shiki/langs/typescript.mjs';
import oneDarkPro from 'shiki/themes/one-dark-pro.mjs';
import oneLight from 'shiki/themes/one-light.mjs';
import { defineConfig } from 'vite';
import { alerts } from '@picomark/plugin-alerts';
import { headingIds } from '@picomark/plugin-heading-ids';
import { highlight } from '@picomark/plugin-highlight';
import { markdown } from '@picomark/vite';
import { charts } from './plugins/charts.ts';
import { siteLinks } from './plugins/links.ts';
import { pages } from './plugins/pages.ts';
import { HEADERS } from './src/headers.ts';
import type { UserConfig } from 'vite';

const SOURCE = '@picomark/source';

const shiki = createHighlighterCoreSync({
	themes: [oneLight, oneDarkPro],
	langs: [javascript, shell, typescript],
	engine: createJavaScriptRegexEngine(),
});

const config: UserConfig = defineConfig({
	root: import.meta.dirname,
	publicDir: '../public',
	// Workspace packages resolve to their sources, as in the root vitest.config.ts, so the site needs no build of them.
	resolve: { conditions: [SOURCE, 'module', 'browser', 'development|production'] },
	ssr: { resolve: { conditions: [SOURCE, 'module', 'node', 'development|production'] } },
	appType: 'mpa',
	build: {
		target: 'es2024',
		// The content security policy doesn't allow fonts in `data:` URLs.
		assetsInlineLimit: 0,
	},
	worker: { format: 'es' },
	preview: { headers: HEADERS },
	plugins: [
		tailwindcss(),
		markdown({
			plugins: [
				charts,
				siteLinks(''),
				alerts(),
				headingIds({
					autolink: {
						behavior: 'append',
						content: '#',
						properties: { ariaHidden: 'true', tabIndex: -1, className: ['anchor'] },
					},
				}),
				highlight({
					highlight: (code, lang) =>
						shiki.codeToHtml(code, {
							lang: lang ?? 'text',
							themes: { light: 'one-light', dark: 'one-dark-pro' },
							defaultColor: 'light-dark()',
							// The comments of both themes are too faint.
							colorReplacements: {
								'one-light': { '#a0a1a7': '#696c77' },
								'one-dark-pro': { '#7f848e': '#989da8' },
							},
						}),
				}),
			],
		}),
		pages(),
	],
});

export default config;
