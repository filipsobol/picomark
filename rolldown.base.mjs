import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'rolldown';
import { isolatedDeclarationPlugin } from 'rolldown/experimental';

// The build of the package in `dir`: `input` maps entry names to source files, and the package's own `dependencies`
// stay external.
export function packageConfig(dir, input) {
	const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	const dependencies = Object.keys(pkg.dependencies ?? {});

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
