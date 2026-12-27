import { playwright } from '@vitest/browser-playwright';
import { configDefaults } from 'vitest/config';
import type { ViteUserConfig } from 'vitest/config';

// Workspace packages resolve to their sources, so tests need no build. Setting conditions replaces Vite's defaults
// (`defaultClientConditions` and `defaultServerConditions`), so they're repeated after ours.
const SOURCE = '@picomark/source';
const PATHOLOGICAL = 'packages/tests/node/pathological.test.ts';

// Annotated instead of defineConfig() because isolatedDeclarations needs an explicit type.
const config: ViteUserConfig = {
	resolve: { conditions: [SOURCE, 'module', 'browser', 'development|production'] },
	ssr: { resolve: { conditions: [SOURCE, 'module', 'node', 'development|production'] } },
	test: {
		projects: [
			{
				extends: true,
				test: {
					name: 'node',
					include: [
						'packages/tests/node/**/*.test.ts',
						'packages/{plugin-*,vite,eslint-parser}/test/node/**/*.test.ts',
					],
					exclude: [...configDefaults.exclude, PATHOLOGICAL],
				},
			},
			{
				extends: true,
				test: {
					// Compares run times, which takes longer than all other Node.js tests together.
					name: 'pathological',
					include: [PATHOLOGICAL],
				},
			},
			{
				extends: true,
				test: {
					name: 'docs',
					include: ['docs/site/test/**/*.test.ts'],
					// The build of the site loads its Vite config with Node.js, which needs the condition too.
					execArgv: [`--conditions=${SOURCE}`],
					// Browsers are slow on CI, where they share a few cores with the other tests.
					testTimeout: 30_000,
					expect: { poll: { timeout: 10_000 } },
				},
			},
			{
				extends: true,
				test: {
					// Tests that need a real browser (DOM APIs) live in `browser/` folders.
					name: 'browser',
					include: ['packages/tests/browser/**/*.test.ts', 'packages/plugin-*/test/browser/**/*.test.ts'],
					browser: {
						enabled: true,
						provider: playwright(),
						headless: true,
						// The tests render no UI, so failure screenshots are blank.
						screenshotFailures: false,
						instances: [{ browser: 'chromium' }, { browser: 'firefox' }],
					},
				},
			},
		],
	},
};

export default config;
