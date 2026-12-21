// Mutation testing (`pnpm mutate`), local only: a full run takes hours. Pass `--mutate <glob>` to mutate other files,
// and `--concurrency <n>` for more runners.
export default {
	testRunner: 'vitest',
	// pnpm hides the runner from Stryker's plugin discovery, which looks next to @stryker-mutator/core.
	plugins: ['@stryker-mutator/vitest-runner'],
	vitest: { configFile: 'vitest.stryker.config.ts' },
	coverageAnalysis: 'perTest',
	// With every file instrumented, the first run of all tests takes about 8 minutes.
	dryRunTimeoutMinutes: 30,
	// Each runner holds a Vitest instance; a mutant can loop and allocate until the heap limit.
	concurrency: 4,
	testRunnerNodeArgs: ['--max-old-space-size=1024'],
	maxTestRunnerReuse: 50,
	// The code that escapes HTML, URLs and Markdown, and that builds HTML, hast and mdast from plugin-changed trees and
	// converted HTML.
	mutate: [
		'packages/core/src/tree/to-hast.ts',
		'packages/core/src/html/cleanup.ts',
		'packages/core/src/markdown/escape.ts',
		'packages/core/src/render/inline.ts',
		'packages/core/src/render/tree.ts',
		'packages/core/src/syntax/link.ts',
		'packages/core/src/syntax/raw-html.ts',
		'packages/core/src/syntax/shared.ts',
		'packages/core/src/syntax/tag-filter.ts',
	],
	reporters: ['clear-text', 'progress', 'html', 'json'],
	htmlReporter: { fileName: 'scratch/stryker/report.html' },
	jsonReporter: { fileName: 'scratch/stryker/report.json' },
	incrementalFile: 'scratch/stryker/incremental.json',
	tempDirName: 'scratch/stryker/tmp',
	ignorePatterns: ['/scratch'],
	// Skips rewriting tsconfig.json, which needs the TypeScript JS API that TypeScript 7 doesn't have. Our tsconfig.json
	// has no `extends` or `references` to rewrite.
	tsconfigFile: '',
};
