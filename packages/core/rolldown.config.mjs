import { packageConfig } from '../../rolldown.base.mjs';

const config = packageConfig(import.meta.dirname, {
	// First, as the order of entries sets the order of modules in the bundles of users, and this one compresses best.
	internal: 'src/internal.ts',
	index: 'src/index.ts',
	lite: 'src/lite.ts',
	'html-mdast': 'src/html-mdast.ts',
	'html-lite': 'src/html-lite.ts',
});

// V8 reads a whole file before it runs, so shorter code starts faster. Top-level names stay, for readable stack traces.
// ASCII, as V8 stores a whole file in two bytes per character if it has one outside Latin-1, such as `\uFFFD`.
config.output.charset = 'ascii';
config.output.minify = { mangle: { toplevel: false } };

// Each file loaded costs time in Node.js. So `lite.js` holds what that entry uses, `index.js` the rest of what its entry
// uses, and the others import from them. A group takes the dependencies of its modules along, and bundlers drop the code
// they don't use.
config.preserveEntrySignatures = 'allow-extension';
config.output.codeSplitting = {
	groups: [
		{ name: 'lite', test: config.input.lite },
		{ name: 'index', test: config.input.index },
	],
};

export default config;
