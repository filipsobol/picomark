import { packageConfig } from '../../rolldown.base.mjs';

const config = packageConfig(import.meta.dirname);

// First, as the order of entries sets the order of modules in the bundles of users, and this one compresses best.
config.input = { internal: config.input.internal, ...config.input };

// V8 reads a whole file before it runs, so shorter code starts faster. Keep function and class names for readable stack traces.
// ASCII, as V8 stores a whole file in two bytes per character if it has one outside Latin-1, such as `\uFFFD`.
config.output.charset = 'ascii';
config.output.minify = { mangle: { keepNames: true } };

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
