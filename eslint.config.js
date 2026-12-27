import markdown from '@eslint/markdown';
import { defineConfig, globalIgnores } from 'eslint/config';
import { withPicomark } from '@picomark/eslint-parser';

// Only for Markdown. `oxlint` checks the code.
export default defineConfig([
	globalIgnores(['scratch/**', '**/dist/**', '**/fixtures/**']),
	{
		files: ['**/*.md'],
		plugins: {
			markdown: withPicomark(markdown),
		},
		extends: ['markdown/recommended'],
		language: 'markdown/gfm',
		rules: {
			// GitHub alerts aren't links.
			'markdown/no-missing-label-refs': [
				'error',
				{ allowLabels: ['!NOTE', '!TIP', '!IMPORTANT', '!WARNING', '!CAUTION'] },
			],
		},
	},
]);
