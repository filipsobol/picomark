import { rolldown } from 'rolldown';
import { loadConfig } from 'rolldown/config';
import { parseAst } from 'rolldown/parseAst';
import { expect, test } from 'vitest';
import type { OutputChunk, RolldownOptions } from 'rolldown';

// Builds each package as `pnpm build` does, in memory, and lists what each entry loads: its modules from the
// packages' src/ and its external imports, through shared chunks and into other workspace packages.
const chunks = new Map<string, OutputChunk>();

for (const name of ['core', 'node', 'browser']) {
	const config = (await loadConfig(new URL(`../../${name}/rolldown.config.mjs`, import.meta.url).pathname, {
		configLoader: 'native',
	})) as RolldownOptions;
	const bundle = await rolldown(config);
	const { output } = await bundle.generate(config.output as object);

	await bundle.close();

	for (const file of output) {
		if (file.type === 'chunk') {
			chunks.set(`${name}/${file.fileName}`, file);
		}
	}
}

// The chunk that `id`, imported from the chunk `from`, names: a chunk of the same package or a workspace package's
// entry. Anything else is external.
function chunkOf(id: string, from: string): string | undefined {
	const sibling = from.slice(0, from.indexOf('/') + 1) + id.replace(/^\.\//, '');

	if (chunks.has(sibling)) {
		return sibling;
	}

	const [, name, entry] = /^@picomark\/(\w+)(?:\/(.+))?$/.exec(id) ?? [];

	return name ? `${name}/${entry ?? 'index'}.js` : undefined;
}

function loads(entry: string): string[] {
	const seen = new Set([entry]);

	for (const fileName of seen) {
		const chunk = chunks.get(fileName);

		if (!chunk) {
			continue;
		}

		for (const id of chunk.moduleIds) {
			seen.add(id.slice(id.lastIndexOf('/packages/') + '/packages/'.length));
		}

		for (const id of chunk.imports) {
			seen.add(chunkOf(id, fileName) ?? id);
		}
	}

	return [...seen];
}

// A bundled package's module IDs are absolute paths, so match anywhere in the ID, not only an external import.
const isParse5 = (id: string) => id.includes('parse5');

test.each(['node/index.js', 'node/compat.js', 'browser/index.js', 'browser/compat.js'])(
	'%s loads neither parse5 nor the HTML converter',
	(entry) => {
		const modules = loads(entry);

		expect(modules).toContain('core/src/index.ts');
		expect(modules.filter((id) => isParse5(id) || id.includes('/src/html'))).toStrictEqual([]);
	},
);

test.each(['browser/html.js', 'browser/html-lite.js'])("%s doesn't load parse5", (entry) => {
	const modules = loads(entry);

	expect(modules).toContain('core/src/html-lite.ts');
	expect(modules.filter(isParse5)).toStrictEqual([]);
});

test('@picomark/node/html loads parse5', () => {
	expect(loads('node/html.js')).toContain('parse5');
});

test.each(['node/lite.js', 'browser/lite.js'])('%s loads no tree code', (entry) => {
	const modules = loads(entry);

	expect(modules).toContain('core/src/lite.ts');
	expect(
		modules.filter((id) =>
			/core\/src\/((tree|markdown|html)\/|(parse\/block-tree|render\/tree|html-[a-z-]+)\.ts$)/.test(id),
		),
	).toStrictEqual([]);
});

test.each(['node/html-lite.js', 'browser/html-lite.js'])('%s loads no plugin runner', (entry) => {
	const modules = loads(entry);

	expect(modules).toContain('core/src/html-lite.ts');
	expect(
		modules.filter((id) => /core\/src\/(tree\/visit|tree\/mdast-insert|html-mdast)\.ts$/.test(id)),
	).toStrictEqual([]);
});

// The browser's HTML parser decodes named character references there, so the table of all names stays out.
test.each(['browser/index.js', 'browser/html.js', 'browser/html-lite.js'])("%s doesn't load entities", (entry) => {
	expect(loads(entry).filter((id) => id.includes('entities'))).toStrictEqual([]);
});

test('@picomark/node loads its own table of entities', () => {
	const modules = loads('node/index.js');

	expect(modules).toContain('node/src/entities.ts');
	expect(modules).not.toContain('entities/decode');
});

// Top-level names declared in `code`, as a bundler renders them.
function topLevelNames(code: string): string[] {
	return parseAst(code).body.flatMap((statement) => {
		const node =
			statement.type === 'ExportNamedDeclaration' && statement.declaration ? statement.declaration : statement;

		if (node.type === 'VariableDeclaration') {
			return node.declarations.flatMap((declarator) =>
				declarator.id.type === 'Identifier' ? [declarator.id.name] : [],
			);
		}

		return (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id
			? [node.id.name]
			: [];
	});
}

// Bundles `source` against the built chunks, as an app's bundler does: tree-shaken, without code splitting.
async function bundleApp(source: string): Promise<string> {
	const app = await rolldown({
		input: 'app.js',
		platform: 'browser',
		plugins: [
			{
				name: 'dist',
				resolveId: (id, importer) =>
					id === 'app.js' ? id : (chunkOf(id, importer ?? 'app/') ?? { id, external: true }),
				load: (id) => (id === 'app.js' ? source : chunks.get(id)!.code),
			},
		],
	});
	const { output } = await app.generate({ format: 'esm', codeSplitting: false });

	await app.close();

	return output[0].code;
}

// A top-level statement with a side effect in a shared chunk keeps markdownToMarkdown's escape tables in every bundle.
// Names that other modules declare too (`lineEnd`) only show that the bundler kept one of them, so they don't count.
const moduleNames = (markdown: boolean) =>
	[...chunks.values()].flatMap((chunk) =>
		Object.entries(chunk.modules)
			.filter(([id]) => /\/core\/src\/markdown\//.test(id) === markdown)
			.flatMap(([, module]) => topLevelNames(module.code ?? '')),
	);
const otherNames = new Set(moduleNames(false));
const markdownNames = new Set(moduleNames(true).filter((name) => !otherNames.has(name)));

test.each([
	['markdownToHtml', 'export { markdownToHtml } from "@picomark/node";'],
	['markdownToMdast', 'export { markdownToMdast } from "@picomark/node";'],
	['@picomark/node/compat', 'export { default } from "@picomark/node/compat";'],
	['@picomark/browser markdownToHtml', 'export { markdownToHtml } from "@picomark/browser";'],
])('a %s bundle has no markdownToMarkdown code', async (_, source) => {
	const names = topLevelNames(await bundleApp(source));

	expect(names.filter((name) => markdownNames.has(name))).toStrictEqual([]);
});

test('a markdownToMarkdown bundle has markdownToMarkdown code', async () => {
	const names = topLevelNames(await bundleApp('export { markdownToMarkdown } from "@picomark/node";'));

	expect(names).toContain('Unsafe');
});
