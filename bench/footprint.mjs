// Untimed: installed packages, install size and minified + gzipped bundle size per Markdown → HTML contender, then per
// HTML → Markdown contender. `node footprint.mjs` prints the tables; `run.mjs` records them for the report.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { rolldown } from 'rolldown';
import { footprintTables } from './report.mjs';

const BENCH = fileURLToPath(new URL('.', import.meta.url));
const ENTRY = join(BENCH, '__footprint_entry.js');
const PLATFORM = `${process.platform}-${process.arch}`;

const comark = (plugins) => `
import { createMarkdownParser } from "comark/core";
import { renderHtmlFromDocument } from "comark/render/html";
import html from "comark/plugins/html";
${plugins.map((name, i) => `import plugin${i} from "comark/plugins/${name}";`).join('\n')}
const parse = createMarkdownParser({
	plugins: [${plugins.map((name, i) => `plugin${i}(${name === 'linkify' ? '{ fuzzyLink: false }' : ''}), `).join('')}html({ markdown: false })],
	headingIds: false,
});
export const render = async (source) => renderHtmlFromDocument(await parse(source));`;
const markdownIt = (create, gfm) => `
${create}
${gfm ? 'import footnote from "markdown-it-footnote";\nimport { tasklist } from "@mdit/plugin-tasklist";' : ''}
${gfm ? 'md.linkify.set({ fuzzyLink: false });' : ''}
const parser = md${gfm ? '.use(footnote).use(tasklist, { label: false })' : ''};
export const render = (source) => parser.render(source);`;
const remark = (gfm) => `
import { unified } from "unified";
import remarkParse from "remark-parse";
${gfm ? 'import remarkGfm from "remark-gfm";' : ''}
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
const processor = unified().use(remarkParse)${gfm ? '.use(remarkGfm)' : ''}
	.use(remarkRehype, { allowDangerousHtml: true }).use(rehypeStringify, { allowDangerousHtml: true }).freeze();
export const render = (source) => String(processor.processSync(source));`;

// `roots` are the packages a user installs for each setup; `entry` is the smallest module using its Markdown → HTML API.
const CONTENDERS = [
	{
		name: '@picomark/node',
		core: {
			roots: ['@picomark/node'],
			entry: `import { markdownToHtml } from "@picomark/node";\nexport const render = markdownToHtml;`,
		},
	},
	{
		name: '@picomark/node/lite',
		core: {
			roots: ['@picomark/node'],
			entry: `import { markdownToHtml } from "@picomark/node/lite";\nexport const render = markdownToHtml;`,
		},
	},
	{
		name: '@picomark/browser',
		core: {
			roots: ['@picomark/browser'],
			entry: `import { markdownToHtml } from "@picomark/browser";\nexport const render = markdownToHtml;`,
		},
	},
	{
		name: '@picomark/browser/lite',
		core: {
			roots: ['@picomark/browser'],
			entry: `import { markdownToHtml } from "@picomark/browser/lite";\nexport const render = markdownToHtml;`,
		},
	},
	{
		name: 'satteri',
		native: true,
		// Its browser build loads the binary from a separate WebAssembly package.
		external: ['@bruits/satteri-wasm32-wasip1'],
		core: {
			roots: ['satteri'],
			entry: `import { markdownToHtml } from "satteri";\nexport const render = (source) => markdownToHtml(source).html;`,
		},
	},
	{
		// Its browser entry has the WebAssembly binary inlined, so this bundle is complete.
		name: 'md4x',
		wasm: true,
		core: {
			roots: ['md4x'],
			entry: `import { init, renderToHtml } from "md4x";\nawait init();\nexport const render = renderToHtml;`,
		},
	},
	{
		name: 'markdown-exit',
		core: {
			roots: ['markdown-exit'],
			entry: markdownIt(
				'import { createMarkdownExit } from "markdown-exit";\nconst md = createMarkdownExit();',
				false,
			),
		},
		gfm: {
			roots: ['markdown-exit', 'markdown-it-footnote', '@mdit/plugin-tasklist'],
			entry: markdownIt(
				'import { createMarkdownExit } from "markdown-exit";\nconst md = createMarkdownExit({ linkify: true });',
				true,
			),
		},
	},
	{
		name: 'marked',
		core: {
			roots: ['marked'],
			entry: `import { Marked } from "marked";\nconst parser = new Marked();\nexport const render = (source) => parser.parse(source);`,
		},
		gfm: {
			roots: ['marked', 'marked-footnote'],
			entry: `import { Marked } from "marked";\nimport footnote from "marked-footnote";\nconst parser = new Marked().use(footnote());\nexport const render = (source) => parser.parse(source);`,
		},
	},
	{
		name: 'markdown-it',
		core: {
			roots: ['markdown-it'],
			entry: markdownIt('import MarkdownIt from "markdown-it";\nconst md = new MarkdownIt();', false),
		},
		gfm: {
			roots: ['markdown-it', 'markdown-it-footnote', '@mdit/plugin-tasklist'],
			entry: markdownIt(
				'import MarkdownIt from "markdown-it";\nconst md = new MarkdownIt({ linkify: true });',
				true,
			),
		},
	},
	{
		name: 'comark',
		core: { roots: ['comark'], entry: comark([]) },
		gfm: { roots: ['comark'], entry: comark(['task-list', 'components', 'footnotes', 'linkify']) },
	},
	{
		name: '@tanstack/markdown',
		core: {
			roots: ['@tanstack/markdown'],
			entry: `import { renderHtml } from "@tanstack/markdown/html";\nconst options = { allowHtml: true, headingIds: false };\nexport const render = (source) => renderHtml(source, options);`,
		},
		gfm: {
			roots: ['@tanstack/markdown'],
			entry: `import { renderHtml } from "@tanstack/markdown/html";\nimport { autolinksExtension } from "@tanstack/markdown/extensions/autolinks";\nconst options = { allowHtml: true, headingIds: false, extensions: [autolinksExtension()] };\nexport const render = (source) => renderHtml(source, options);`,
		},
	},
	{
		name: 'unified',
		core: { roots: ['unified', 'remark-parse', 'remark-rehype', 'rehype-stringify'], entry: remark(false) },
		gfm: {
			roots: ['unified', 'remark-parse', 'remark-gfm', 'remark-rehype', 'rehype-stringify'],
			entry: remark(true),
		},
	},
];

// The same for HTML → Markdown, with the setups of the `html-markdown` suite.
const HTML_CONTENDERS = [
	{
		name: '@picomark/node/html',
		roots: ['@picomark/node'],
		entry: `import { htmlToMarkdown } from "@picomark/node/html";\nexport const render = htmlToMarkdown;`,
	},
	{
		name: '@picomark/node/html/lite',
		roots: ['@picomark/node'],
		entry: `import { htmlToMarkdown } from "@picomark/node/html/lite";\nexport const render = htmlToMarkdown;`,
	},
	{
		name: '@picomark/browser/html',
		roots: ['@picomark/browser'],
		entry: `import { htmlToMarkdown } from "@picomark/browser/html";\nexport const render = htmlToMarkdown;`,
	},
	{
		name: '@picomark/browser/html/lite',
		roots: ['@picomark/browser'],
		entry: `import { htmlToMarkdown } from "@picomark/browser/html/lite";\nexport const render = htmlToMarkdown;`,
	},
	{
		name: 'unified',
		roots: ['unified', 'rehype-parse', 'rehype-remark', 'remark-gfm', 'remark-stringify'],
		entry: `
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
const processor = unified().use(rehypeParse).use(rehypeRemark).use(remarkGfm).use(remarkStringify).freeze();
export const render = (html) => String(processor.processSync(html));`,
	},
	{
		name: 'turndown',
		roots: ['turndown'],
		entry: `
import TurndownService from "turndown";
const service = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" }).remove(["script", "style"]);
export const render = (html) => service.turndown(html);`,
	},
	{
		name: 'node-html-markdown',
		roots: ['node-html-markdown'],
		entry: `
import { NodeHtmlMarkdown } from "node-html-markdown";
const converter = new NodeHtmlMarkdown();
export const render = (html) => converter.translate(html);`,
	},
];

// turndown with GFM: tables, task lists and strikethrough need `turndown-plugin-gfm`.
const turndownGfm = `
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
const service = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" }).remove(["script", "style"]).use(gfm);
export const htmlToMarkdown = (html) => service.turndown(html);`;
const markdownEntry = (name) =>
	CONTENDERS.find((contender) => contender.name === name).gfm.entry.replace(
		'export const render =',
		'export const markdownToHtml =',
	);

// Setups that convert both ways, as an editor that round-trips does: one bundle with a Markdown → HTML function and an
// HTML → Markdown function, each set up as above.
const BOTH_WAYS = [
	{
		name: '@picomark/browser',
		roots: ['@picomark/browser'],
		entry: `export { markdownToHtml } from "@picomark/browser";\nexport { htmlToMarkdown } from "@picomark/browser/html";`,
	},
	{
		name: '@picomark/browser/lite',
		roots: ['@picomark/browser'],
		entry: `export { markdownToHtml } from "@picomark/browser/lite";\nexport { htmlToMarkdown } from "@picomark/browser/html/lite";`,
	},
	{
		name: 'unified',
		roots: [
			'unified',
			'remark-parse',
			'remark-gfm',
			'remark-rehype',
			'rehype-stringify',
			'rehype-parse',
			'rehype-remark',
			'remark-stringify',
		],
		entry: `
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkStringify from "remark-stringify";
const markdownToHtmlProcessor = unified().use(remarkParse).use(remarkGfm)
	.use(remarkRehype, { allowDangerousHtml: true }).use(rehypeStringify, { allowDangerousHtml: true }).freeze();
const htmlToMarkdownProcessor = unified().use(rehypeParse).use(rehypeRemark).use(remarkGfm).use(remarkStringify).freeze();
export const markdownToHtml = (source) => String(markdownToHtmlProcessor.processSync(source));
export const htmlToMarkdown = (html) => String(htmlToMarkdownProcessor.processSync(html));`,
	},
	{
		name: 'marked + turndown',
		roots: ['marked', 'marked-footnote', 'turndown', 'turndown-plugin-gfm'],
		entry: `${markdownEntry('marked')}\n${turndownGfm}`,
	},
	{
		name: 'markdown-it + turndown',
		roots: ['markdown-it', 'markdown-it-footnote', '@mdit/plugin-tasklist', 'turndown', 'turndown-plugin-gfm'],
		entry: `${markdownEntry('markdown-it')}\n${turndownGfm}`,
	},
];

function filesSize(dir) {
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile())
		.reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
}

// Workspace packages (picomark's own) are linked from their source directories rather than pnpm's virtual store.
const isWorkspace = (dir) => !dir.includes('/node_modules/');

// What a user installs of a package: all its files, or for a workspace package what it publishes.
const packageSize = (dir) =>
	isWorkspace(dir) ? filesSize(join(dir, 'dist')) + statSync(join(dir, 'package.json')).size : filesSize(dir);

// pnpm links each package's dependencies next to it in its virtual store directory, so the siblings are its dependencies.
// A workspace package has its dependencies in its own node_modules.
function dependencyDirs(dir) {
	if (isWorkspace(dir)) {
		const { dependencies = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));

		return Object.keys(dependencies).map((name) => realpathSync(join(dir, 'node_modules', name)));
	}

	const { name, peerDependenciesMeta = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
	const nodeModules = name.startsWith('@') ? dirname(dirname(dir)) : dirname(dir);

	// npm, pnpm and Yarn don't install optional peer dependencies by default, so they don't count.
	return readdirSync(nodeModules)
		.filter((entry) => !entry.startsWith('.'))
		.flatMap((entry) =>
			entry.startsWith('@') ? readdirSync(join(nodeModules, entry)).map((sub) => `${entry}/${sub}`) : [entry],
		)
		.filter((entry) => !peerDependenciesMeta[entry]?.optional)
		.map((entry) => realpathSync(join(nodeModules, entry)))
		.filter((path) => path !== dir);
}

function rootDirs(roots) {
	return roots.map((root) => realpathSync(join(BENCH, 'node_modules', root)));
}

function install(roots) {
	const seen = new Set();
	const queue = rootDirs(roots);

	while (queue.length) {
		const dir = queue.pop();

		if (seen.has(dir)) {
			continue;
		}

		seen.add(dir);
		queue.push(...dependencyDirs(dir));
	}

	const bytes = [...seen].reduce((sum, dir) => sum + packageSize(dir), 0);

	return { packages: seen.size, bytes, dirs: [...seen] };
}

async function bundle(entry, external) {
	const build = await rolldown({
		input: ENTRY,
		cwd: BENCH,
		platform: 'browser',
		external,
		onLog(level, log) {
			if (level === 'warn') {
				throw new Error(log.message);
			}
		},
		plugins: [
			{
				name: 'entry',
				resolveId: (id) => (id === ENTRY ? id : null),
				load: (id) => (id === ENTRY ? entry : null),
			},
		],
	});
	const { output } = await build.generate({ format: 'esm', minify: true, codeSplitting: false });

	await build.close();

	const code = output.map((chunk) => chunk.code ?? '').join('');

	return { min: Buffer.byteLength(code), gzip: gzipSync(code, { level: 9 }).length };
}

// The addon for this platform: md4x's package has one for each platform.
const nativeBinary = (dirs) =>
	dirs
		.flatMap((dir) =>
			readdirSync(dir, { recursive: true })
				.filter((file) => file.endsWith('.node') && file.includes(PLATFORM) && !file.includes('musl'))
				.map((file) => join(dir, file)),
		)
		.reduce((sum, file) => sum + statSync(file).size, 0);

/**
 * Packages, install size and bundle size per Markdown → HTML contender (`markdown`), per HTML → Markdown one (`html`),
 * and per setup that converts both ways (`both`).
 */
export async function footprint() {
	const markdown = [];
	const html = [];

	for (const { name, native, wasm, external, core, gfm = core } of CONTENDERS) {
		const coreInstall = install(core.roots);
		const gfmInstall = install(gfm.roots);
		const coreBundle = await bundle(core.entry, external);
		const gfmBundle = gfm === core ? coreBundle : await bundle(gfm.entry, external);

		markdown.push({
			name,
			native: Boolean(native),
			wasm: Boolean(wasm),
			corePackages: coreInstall.packages,
			gfmPackages: gfmInstall.packages,
			installBytes: gfmInstall.bytes,
			coreMin: coreBundle.min,
			coreGzip: coreBundle.gzip,
			gfmGzip: gfmBundle.gzip,
			binaryBytes: native || wasm ? nativeBinary(gfmInstall.dirs) : 0,
		});
	}

	for (const { name, roots, entry } of HTML_CONTENDERS) {
		const { packages, bytes } = install(roots);
		const { min, gzip } = await bundle(entry, []);

		html.push({ name, packages, bytes, min, gzip });
	}

	const both = [];

	for (const { name, roots, entry } of BOTH_WAYS) {
		const { packages, bytes } = install(roots);
		const { min, gzip } = await bundle(entry, []);

		both.push({ name, packages, bytes, min, gzip });
	}

	return { markdown, html, both };
}

if (import.meta.main) {
	console.log(footprintTables(await footprint()));
}
