// Bundles the current packages for the playground, as `docs/public/releases/<version>.js`. Run it when preparing a release.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import packageJson from '../../../packages/node/package.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));

await build({
	configFile: false,
	root,
	publicDir: false,
	resolve: { conditions: ['@picomark/source', 'module', 'browser', 'development|production'] },
	build: {
		target: 'es2024',
		outDir: '../public/releases',
		emptyOutDir: false,
		modulePreload: false,
		rolldownOptions: {
			input: 'src/playground/library.ts',
			preserveEntrySignatures: 'strict',
			output: { entryFileNames: `${packageJson.version}.js` },
		},
	},
});
