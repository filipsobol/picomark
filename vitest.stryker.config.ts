import { configDefaults } from 'vitest/config';
import config from './vitest.config.ts';
import type { ViteUserConfig } from 'vitest/config';

const PACKAGES = import.meta.dirname + '/packages/';

// Stryker's Vitest runner has no project filter, so this config keeps only the Node project.
const nodeOnly: ViteUserConfig = {
	...config,
	// Stryker's sandbox links node_modules back to the project, so workspace packages would resolve to the original,
	// unmutated sources. Point them at the sandbox's copy, following the packages' `@picomark/source` exports, where
	// each subpath such as `@picomark/node/lite` is a file of the same name in `src`, and `html/lite` is `html-lite`.
	resolve: {
		...config.resolve,
		alias: [
			{ find: /^picomark$/, replacement: PACKAGES + 'core/src/index.ts' },
			{ find: /^picomark\/([\w-]+)$/, replacement: PACKAGES + 'core/src/$1.ts' },
			{ find: /^@picomark\/(\w+)\/html\/lite$/, replacement: PACKAGES + '$1/src/html-lite.ts' },
			{ find: /^@picomark\/(\w+)$/, replacement: PACKAGES + '$1/src/index.ts' },
			{ find: /^@picomark\/(\w+)\/([\w-]+)$/, replacement: PACKAGES + '$1/src/$2.ts' },
		],
	},
	test: {
		...config.test,
		// Instrumented code is several times slower, and the dry run runs every test file in one worker.
		testTimeout: 60_000,
		// The pathological tests are three quarters of the suite's time, and their timing checks mean little on
		// instrumented code. Each mutant that no test kills would run them again.
		exclude: [...configDefaults.exclude, 'packages/tests/node/pathological.test.ts'],
		projects: config.test!.projects!.filter(
			(project) => typeof project === 'object' && 'test' in project && project.test?.name === 'node',
		),
	},
};

export default nodeOnly;
