import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defineConfig } from 'rolldown';
import { isolatedDeclarationPlugin } from 'rolldown/experimental';

// The build of the package in `dir`: its `exports` are the entries, and its `dependencies` and `peerDependencies` stay
// external.
export function packageConfig(dir) {
	const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	const input = Object.fromEntries(
		Object.values(pkg.exports).map((entry) => [basename(entry.import, '.js'), entry['@picomark/source']]),
	);
	const dependencies = Object.keys({
		...pkg.dependencies,
		...pkg.peerDependencies,
	});

	return defineConfig({
		cwd: dir,
		input,
		external: (id) => dependencies.some((name) => id === name || id.startsWith(name + '/')),
		platform: 'browser',
		transform: { target: 'es2024' },
		plugins: [isolatedDeclarationPlugin()],
		output: {
			dir: join(dir, 'dist'),
			cleanDir: true,
			format: 'esm',
			// Shared chunks are named after a module in them; fixed names keep rebuilds from leaving old hashed chunks behind.
			chunkFileNames: '[name].js',
		},
	});
}

export default () => packageConfig(process.cwd());
