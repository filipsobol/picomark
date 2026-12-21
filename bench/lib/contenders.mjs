import { pageNames } from './fixtures.mjs';

const SATTERI_FEATURES = { gfm: true, frontmatter: false, math: false, headingAttributes: false };
const RAW_HTML = { allowDangerousHtml: true };
const ALL_FIXTURES = ['small', 'medium', 'gfm', 'large', 'chat'];
const PLUGIN_FIXTURES = ['small', 'medium', 'chat'];
const DEEPER = [0, 2, 3, 4, 5, 6, 6];

// The heading plugin for picomark and Sätteri; both set fields through the context (`ctx.set`/`ctx.setProperty`).
const picomarkHeadingPlugin = {
	name: 'heading-depth',
	heading(node, ctx) {
		ctx.set(node, 'depth', DEEPER[node.depth]);
	},
};
const satteriHeadingPlugin = {
	name: 'heading-depth',
	heading(node, ctx) {
		ctx.setProperty(node, 'depth', DEEPER[node.depth]);
	},
};

// The node-counting plugin: a visitor for every mdast node type the fixtures can contain, except `root`, which Sätteri
// has no visitor for. picomark and Sätteri take the same plugin object.
const COUNTED_TYPES = [
	'blockquote',
	'list',
	'listItem',
	'paragraph',
	'heading',
	'thematicBreak',
	'code',
	'html',
	'table',
	'tableRow',
	'tableCell',
	'footnoteDefinition',
	'definition',
	'text',
	'emphasis',
	'strong',
	'delete',
	'inlineCode',
	'link',
	'image',
	'linkReference',
	'imageReference',
	'footnoteReference',
	'break',
];
let counted = 0;

const count = () => {
	counted++;
};

const countingPlugin = {
	name: 'count-nodes',
	...Object.fromEntries(COUNTED_TYPES.map((type) => [type, count])),
};

/** Returns the nodes the `plugins-heavy` plugins counted since the last call, for `check.mjs`. */
export function takeCounted() {
	const result = counted;

	counted = 0;

	return result;
}

async function importDist(specifier) {
	const url = import.meta.resolve(specifier);

	try {
		return await import(url);
	} catch (error) {
		if (error.code !== 'ERR_MODULE_NOT_FOUND' || error.url !== url) {
			throw error;
		}

		throw new Error(`Missing ${specifier} build. Run \`pnpm build\` from the picomark root before benchmarking.`);
	}
}

async function withGfmPlugins(parser) {
	const { default: footnote } = await import('markdown-it-footnote');
	const { tasklist } = await import('@mdit/plugin-tasklist');

	// GFM doesn't link a bare `example.com`, which linkify-it links by default. `fuzzyLink: false` also stops linkify-it
	// from linking `www.example.com`, which GFM does link.
	parser.linkify.set({ fuzzyLink: false });

	return parser.use(footnote).use(tasklist, { label: false });
}

async function unifiedHtml(parsers) {
	const { unified } = await import('unified');
	const { default: remarkRehype } = await import('remark-rehype');
	const { default: rehypeStringify } = await import('rehype-stringify');
	let processor = unified();

	for (const plugin of parsers) {
		processor = processor.use(plugin);
	}

	processor = processor.use(remarkRehype, RAW_HTML).use(rehypeStringify, RAW_HTML).freeze();

	return (source) => String(processor.processSync(source));
}

// comark/core runs only the given plugins: no auto-closing of unterminated syntax, which none of the other contenders
// does, and no default `security()` sanitizing, which none of them does either.
async function comarkGfmOptions() {
	const { default: taskList } = await import('comark/plugins/task-list');
	const { default: components } = await import('comark/plugins/components');
	const { default: footnotes } = await import('comark/plugins/footnotes');
	const { default: html } = await import('comark/plugins/html');
	const { default: linkify } = await import('comark/plugins/linkify');

	return {
		// Footnote references don't render without `components` (checked with 0.10.0).
		// GFM doesn't link a bare `example.com`. linkify-it 6, which Comark uses, already defaults to `fuzzyLink: false`;
		// it's set here so it doesn't depend on that default. Like markdown-it, it then leaves `www.example.com` unlinked.
		plugins: [taskList(), components(), footnotes(), html({ markdown: false }), linkify({ fuzzyLink: false })],
		headingIds: false,
	};
}

async function comarkParser(options) {
	const { createMarkdownParser } = await import('comark/core');

	return createMarkdownParser(options);
}

// Markdown → HTML with GFM on, for the corpus workloads. Each contender uses its fastest documented setup; the line
// above each loader cites it.
export const markdown = {
	// picomark's own README: one `markdownToHtml` call. Raw HTML on, as for the others.
	async picomark() {
		const { markdownToHtml } = await importDist('@picomark/node');

		return (source) => markdownToHtml(source, RAW_HTML);
	},
	// The same call from the entry without document plugins.
	async 'picomark-lite'() {
		const { markdownToHtml } = await importDist('@picomark/node/lite');

		return (source) => markdownToHtml(source, RAW_HTML);
	},
	// unified with @picomark/node/compat in place of remark-parse and remark-gfm, as in `unified` below.
	async 'picomark-compat'() {
		const { default: picomarkParse } = await importDist('@picomark/node/compat');

		return unifiedHtml([picomarkParse]);
	},
	// satteri@0.11.7 README, "Markdown to HTML". Without plugins, `markdownToHtml` makes one native call
	// (`markdownToHtmlFast` in its dist/compile.js).
	async satteri() {
		const { markdownToHtml } = await import('satteri');

		return (source) => markdownToHtml(source, { features: SATTERI_FEATURES }).html;
	},
	// md4x@0.0.30 README, "NAPI (Node.js native)": `renderToHtml(source)`, one native call. `init` loads the addon, which the
	// first render would otherwise do, so it counts as import time, as for Sätteri. GFM, footnotes and raw HTML are always
	// on, and so are its other extensions: its only options are `full`, `headingIds`, `heal` and `highlighter`, all off.
	async md4x() {
		const { init, renderToHtml } = await import('md4x');

		await init();

		return (source) => renderToHtml(source);
	},
	// markdown-exit@2.1.3 README, "Usage": one `createMarkdownExit` instance, reused.
	async 'markdown-exit'() {
		const { createMarkdownExit } = await import('markdown-exit');
		const parser = await withGfmPlugins(createMarkdownExit({ html: true, linkify: true }));

		return (source) => parser.render(source);
	},
	// marked@18.4.1 docs, Advanced Usage, "Instance" (https://marked.js.org/using_advanced#instance): one `new Marked()`
	// instance with its extensions, reused.
	async marked() {
		const { Marked } = await import('marked');
		const { default: footnote } = await import('marked-footnote');
		const parser = new Marked({ gfm: true }).use(footnote());

		return (source) => parser.parse(source);
	},
	// markdown-it@15.0.3 README, "Usage": one `MarkdownIt` instance, reused.
	async 'markdown-it'() {
		const { default: MarkdownIt } = await import('markdown-it');
		const parser = await withGfmPlugins(new MarkdownIt({ html: true, linkify: true }));

		return (source) => parser.render(source);
	},
	// comark@0.10.0 `createMarkdownParser` from `comark/core` and `renderHtmlFromDocument` from `comark/render/html`
	// (their .d.ts docs): one parser, reused, only the plugins needed, and the HTML renderer without the Markdown one.
	async comark() {
		const { renderHtmlFromDocument } = await import('comark/render/html');
		const parse = await comarkParser(await comarkGfmOptions());

		return async (source) => renderHtmlFromDocument(await parse(source));
	},
	// @tanstack/markdown@1.2.1 README and its render-markdown skill: `renderHtml(source, options)`, sync. Raw HTML
	// (`allowHtml`) and bare and `<…>` URLs (`autolinksExtension`) are opt-in, and heading IDs are on by default.
	async 'tanstack-markdown'() {
		const { renderHtml } = await import('@tanstack/markdown/html');
		const { autolinksExtension } = await import('@tanstack/markdown/extensions/autolinks');
		const options = { allowHtml: true, headingIds: false, extensions: [autolinksExtension()] };

		return (source) => renderHtml(source, options);
	},
	// unified@11.0.5 readme, "processor.freeze()" and "processor.processSync()": one frozen processor, sync.
	async unified() {
		const { default: remarkParse } = await import('remark-parse');
		const { default: remarkGfm } = await import('remark-gfm');

		return unifiedHtml([remarkParse, remarkGfm]);
	},
};

// Chat streaming: each loader returns a function that starts a message and returns the render function for its
// growing text. The others re-render the whole text on every update; Comark uses its streaming mode.
export const streaming = {
	...Object.fromEntries(
		Object.entries(markdown).map(([name, load]) => [
			name,
			async () => {
				const render = await load();

				return () => render;
			},
		]),
	),
	// comark@0.10.0 `createSerializedMarkdownParser` from `comark/core` (core.d.ts): one parser per stream,
	// `streaming: true`. It reuses stable nodes from the previous parse. No auto-close, as for `comark`: the other
	// contenders do no such work.
	async comark() {
		const { createSerializedMarkdownParser } = await import('comark/core');
		const { renderHtmlFromDocument } = await import('comark/render/html');
		const options = await comarkGfmOptions();

		return () => {
			const parse = createSerializedMarkdownParser(options);

			return async (source) => renderHtmlFromDocument(await parse(source, { streaming: true }));
		};
	},
};

const pluginsLight = {
	async picomark() {
		const { markdownToHtml } = await importDist('@picomark/node');
		// Frontmatter off, as for Sätteri and unified here.
		const options = { ...RAW_HTML, frontmatter: false, plugins: [picomarkHeadingPlugin] };

		return (source) => markdownToHtml(source, options);
	},
	async satteri() {
		const { markdownToHtml } = await import('satteri');
		const options = { features: SATTERI_FEATURES, mdastPlugins: [satteriHeadingPlugin] };

		return (source) => markdownToHtml(source, options).html;
	},
	async unified() {
		const { default: remarkParse } = await import('remark-parse');
		const { default: remarkGfm } = await import('remark-gfm');
		const { visit } = await import('unist-util-visit');

		const heading = () => (tree) => {
			visit(tree, 'heading', (node) => {
				node.depth = DEEPER[node.depth];
			});
		};

		return unifiedHtml([remarkParse, remarkGfm, heading]);
	},
};

const pluginsHeavy = {
	async picomark() {
		const { markdownToHtml } = await importDist('@picomark/node');
		const options = { ...RAW_HTML, frontmatter: false, plugins: [countingPlugin] };

		return (source) => markdownToHtml(source, options);
	},
	async satteri() {
		const { markdownToHtml } = await import('satteri');
		const options = { features: SATTERI_FEATURES, mdastPlugins: [countingPlugin] };

		return (source) => markdownToHtml(source, options).html;
	},
	async unified() {
		const { default: remarkParse } = await import('remark-parse');
		const { default: remarkGfm } = await import('remark-gfm');
		const { visit } = await import('unist-util-visit');

		const countNodes = () => (tree) => {
			visit(tree, count);
			// The root isn't counted, as for picomark and Sätteri.
			counted--;
		};

		return unifiedHtml([remarkParse, remarkGfm, countNodes]);
	},
};

const markdownOutput = {
	async picomark() {
		const { markdownToMarkdown } = await importDist('@picomark/node');

		return (source) => markdownToMarkdown(source);
	},
	async unified() {
		const { unified } = await import('unified');
		const { default: remarkParse } = await import('remark-parse');
		const { default: remarkGfm } = await import('remark-gfm');
		const { default: remarkFrontmatter } = await import('remark-frontmatter');
		const { default: remarkStringify } = await import('remark-stringify');
		const processor = unified()
			.use(remarkParse)
			.use(remarkGfm)
			.use(remarkFrontmatter, ['yaml', 'toml'])
			.use(remarkStringify)
			.freeze();

		return (source) => String(processor.processSync(source));
	},
	async comark() {
		const { renderMarkdown } = await import('comark/render');
		const parse = await comarkParser(await comarkGfmOptions());

		return async (source) => renderMarkdown(await parse(source));
	},
};

// Speed only for turndown and node-html-markdown: their Markdown style and coverage differ from remark's.
const htmlMarkdown = {
	async picomark() {
		const { htmlToMarkdown } = await importDist('@picomark/node/html');

		return (html) => htmlToMarkdown(html);
	},
	async 'picomark-lite'() {
		const { htmlToMarkdown } = await importDist('@picomark/node/html/lite');

		return (html) => htmlToMarkdown(html);
	},
	async unified() {
		const { unified } = await import('unified');
		const { default: rehypeParse } = await import('rehype-parse');
		const { default: rehypeRemark } = await import('rehype-remark');
		const { default: remarkGfm } = await import('remark-gfm');
		const { default: remarkStringify } = await import('remark-stringify');
		const processor = unified().use(rehypeParse).use(rehypeRemark).use(remarkGfm).use(remarkStringify).freeze();

		return (html) => String(processor.processSync(html));
	},
	async turndown() {
		const { default: TurndownService } = await import('turndown');
		// remark-stringify's heading and code block style; turndown's defaults are setext and indented. Unlike the
		// others, turndown keeps the text of scripts and styles unless told to remove them.
		const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' }).remove([
			'script',
			'style',
		]);

		return (html) => service.turndown(html);
	},
	async 'node-html-markdown'() {
		const { NodeHtmlMarkdown } = await import('node-html-markdown');
		const converter = new NodeHtmlMarkdown();

		return (html) => converter.translate(html);
	},
};

// Every result is a string, consumed by counting its UTF-8 bytes.
export const suites = {
	'plugins-light': {
		fixtures: PLUGIN_FIXTURES,
		contenders: pluginsLight,
	},
	'plugins-heavy': {
		fixtures: PLUGIN_FIXTURES,
		contenders: pluginsHeavy,
	},
	'markdown-output': {
		fixtures: ALL_FIXTURES,
		contenders: markdownOutput,
	},
	'html-markdown': {
		fixtures: pageNames,
		contenders: htmlMarkdown,
		// Fixtures a contender doesn't run, with the reason shown in the results.
		skip: { 'node-html-markdown': { nodedocs: 'about 28 s per conversion' } },
	},
};
