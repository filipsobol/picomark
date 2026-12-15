// Results from a run's raw JSONL. `node report.mjs <run.jsonl>` prints them; with `--write` it writes
// `../docs/benchmarks.md` and its charts to `../docs/public/benchmarks/`.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { render } from 'pele';
import { suites } from './lib/contenders.mjs';

const MIB = 1024;
const PICOMARK = new Set(['picomark', 'picomark-lite', 'picomark-compat']);
const NATIVE = new Set(['satteri', 'md4x']);
const HIGH_CV = 0.05;
const VARIATION_NOTE = '† varied by more than 5% between runs (coefficient of variation).\n';
// Ratios within this factor read as "level with".
const LEVEL = 1.05;
const FRAME_MS = 16;
const COLD_HEADING = 'Command-line tools and serverless functions (one file, fresh process)';
const UNBUNDLED_NOTE =
	"Import time includes loading each library's files unbundled, which costs libraries split into many files more.";
const CORPUS_TITLES = { node: 'Node.js docs', 'npm-readmes': 'npm READMEs' };
const OUTPUT = new URL('../docs/benchmarks.md', import.meta.url);
const CHARTS = new URL('../docs/public/benchmarks/', import.meta.url);
// Chart styling. The SVGs are shown as images, where the page's CSS doesn't apply, so the colors are fixed.
// picomark's bars: `picomark`, `picomark lite` and their footprint entries, such as `picomark (browser)`.
const highlighted = (text) => text.startsWith('picomark');
const HIGHLIGHT = '#f58518';
const BACKGROUND = '#ffffff';
const CHAR_WIDTH_EM = 0.65;
const DATA_LABELS = { xyChart: { showDataLabel: true } };

// Every contender's display name, its npm package (for the version) and what it is, in the order of the contenders table.
const CONTENDERS = {
	picomark: { name: 'picomark', package: '@picomark/node', about: '`markdownToHtml` from `@picomark/node`' },
	'picomark-lite': {
		name: 'picomark lite',
		package: '@picomark/node',
		about: 'the same `markdownToHtml` from `@picomark/node/lite` (and `htmlToMarkdown` from `@picomark/node/html/lite`), with syntax plugins only, for faster imports and smaller bundles',
	},
	'picomark-compat': {
		name: 'unified + picomark',
		package: '@picomark/node',
		about: "unified as below, with picomark's parser (`@picomark/node/compat`) in place of remark-parse and remark-gfm",
	},
	satteri: { name: 'Sätteri (Rust)', package: 'satteri', about: 'Rust parser, run as a native Node.js addon' },
	md4x: {
		// `‡` refers to a footnote under the contenders table.
		name: 'md4x (Zig)‡',
		package: 'md4x',
		about: 'Zig parser with component syntax, run as a native Node.js addon',
	},
	'markdown-exit': { name: 'markdown-exit', package: 'markdown-exit', about: 'TypeScript rewrite of markdown-it' },
	'markdown-it': { name: 'markdown-it', package: 'markdown-it', about: 'pluggable parser' },
	marked: { name: 'marked', package: 'marked', about: 'parser built for speed' },
	comark: {
		name: 'comark',
		package: 'comark',
		about: 'parser with components and a streaming mode for AI output',
	},
	'tanstack-markdown': {
		// Escaped for Markdown; `*` refers to the footnote under the contenders table.
		name: 'tanstack-markdown\\*',
		package: '@tanstack/markdown',
		about: 'small renderer for blogs and docs',
	},
	unified: {
		name: 'unified',
		package: 'unified',
		about: 'remark-parse, remark-gfm, remark-rehype and rehype-stringify',
	},
	turndown: { name: 'turndown', package: 'turndown', about: 'HTML → Markdown converter' },
	'node-html-markdown': {
		name: 'node-html-markdown',
		package: 'node-html-markdown',
		about: 'HTML → Markdown converter',
	},
};
// Headings and introductions of the fixture suites.
const SUITES = {
	'plugins-light': {
		heading: '### Light plugin',
		chart: 'Plugin changing headings',
		intro: 'One plugin that moves every heading one level deeper.',
	},
	'plugins-heavy': {
		heading: '### Heavy plugin',
		chart: 'Plugin visiting every node',
		intro: 'One plugin that visits every node and counts it, without changing the output.',
	},
	'markdown-output': {
		heading: '## Markdown → Markdown',
		chart: 'Markdown → Markdown',
		intro: 'Parses Markdown and writes it back, as formatters do. Comark writes Markdown in its own style, so compare it for speed only.',
	},
	'html-markdown': {
		heading: '## HTML → Markdown',
		chart: 'HTML → Markdown',
		intro: 'Converts saved web pages to Markdown. turndown and node-html-markdown write Markdown in their own style, so compare them for speed only.',
	},
};

const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => sum(values) / values.length;
const label = (contender) => CONTENDERS[contender].name;

function median(values) {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = sorted.length >> 1;

	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const cv = (values) =>
	Math.sqrt(sum(values.map((value) => (value - mean(values)) ** 2)) / (values.length - 1)) / mean(values);

// 2 significant figures under 100, whole numbers above (for tables).
const num = (value) =>
	value >= 100 ? Math.round(value).toLocaleString('en-US') : String(Number(value.toPrecision(2)));
// `num` without thousands separators, for chart data. Pele prints each bar's value as given.
const rawNum = (value) => (value >= 100 ? Math.round(value) : Number(value.toPrecision(2)));

// The median of `metric` over `runs`, marked with † when it varied by more than 5% between rounds.
function medianOf(runs, metric) {
	const values = runs.map(metric);

	return `${num(median(values))}${cv(values) > HIGH_CV ? ' †' : ''}`;
}

// Charts are SVG files rendered from Mermaid with Pele, shown as images. Long labels and bold ones need more room than
// Pele's font metrics give them in the viewer's sans-serif font, so each character is measured generously.
function measureWidth(text, size) {
	return text.length * size * CHAR_WIDTH_EM;
}

// Adds a background, so the chart is legible on dark pages too, then makes picomark's labels bold and its bars stand out.
// Pele writes one `<rect` per bar, in label order, and each label as `>label</text>`.
function styleChart(svg, labels) {
	const [head, ...bars] = svg.split('<rect ');

	if (bars.length !== labels.length) {
		throw new Error(`Chart has ${bars.length} bars for ${labels.length} labels`);
	}

	let styled = [head, ...bars.map((bar, i) => (highlighted(labels[i]) ? `fill="${HIGHLIGHT}" ${bar}` : bar))].join(
		'<rect ',
	);

	for (const name of labels.filter(highlighted)) {
		if (!styled.includes(`>${name}</text>`)) {
			throw new Error(`Chart has no label ${name}`);
		}

		styled = styled.replace(`>${name}</text>`, ` font-weight="bold">${name}</text>`);
	}

	const start = styled.indexOf('>') + 1;

	return `${styled.slice(0, start)}<rect width="100%" height="100%" fill="${BACKGROUND}"/>${styled.slice(start)}`;
}

// Horizontal bar chart of medians per contender, sorted best-first. Stores the SVG as `charts[name]` and returns the image.
// `unit` labels the value axis and goes in the title; leave it empty for plain counts.
function barChart(charts, name, title, unit, rows, higherIsBetter) {
	const sorted = rows.toSorted((a, b) => (higherIsBetter ? b.value - a.value : a.value - b.value));
	// Labels are Markdown text, as in the alt text; the SVG gets them unescaped.
	const markdownLabels = sorted.map((row) => row.label ?? label(row.contender));
	const labels = markdownLabels.map((text) => text.replaceAll('\\*', '*'));
	const values = sorted.map(({ value }) => rawNum(value));
	const caption = `${title} (${unit ? `${unit}, ` : ''}${higherIsBetter ? 'higher' : 'lower'} is better)`;
	const source = [
		'xychart-beta horizontal',
		`    title ${JSON.stringify(caption)}`,
		`    x-axis [${labels.map((text) => JSON.stringify(text)).join(', ')}]`,
		...(unit ? [`    y-axis ${JSON.stringify(unit)}`] : []),
		`    bar [${values.join(', ')}]`,
	].join('\n');
	const alt = `${caption}: ${markdownLabels.map((text, i) => `${text} ${values[i]}`).join(', ')}`;

	charts.set(
		name,
		styleChart(render(source, { measurer: { width: measureWidth }, config: DATA_LABELS }).svg, labels),
	);

	return [`![${alt}](public/benchmarks/${name}.svg)`, ''];
}

const rounds = (runs) => new Set(runs.map(({ round }) => round)).size;
const byContender = (runs) => [...Map.groupBy(runs, ({ contender }) => contender)];
const medianRows = (runs, metric) =>
	byContender(runs).map(([contender, own]) => ({ contender, value: median(own.map(metric)) }));
const medianFor = (runs, contender, metric) => median(runs.filter((run) => run.contender === contender).map(metric));

// `rows` are arrays of cells. `align` has an `l` or `r` per column; by default only the first is left-aligned.
function table(header, rows, align = 'l') {
	return [header, header.map((_, i) => ((align[i] ?? 'r') === 'l' ? '---' : '---:')), ...rows]
		.map((cells) => `| ${cells.join(' | ')} |`)
		.join('\n');
}

// A row per contender, in the order they first ran: the display name, then `cells(runs)`.
const detailTable = (runs, header, cells) =>
	table(
		['Library', ...header],
		byContender(runs).map(([contender, own]) => [label(contender), ...cells(own)]),
	);

const details = (summary, body) => [`<details><summary>${summary}</summary>\n`, ...body, '</details>\n'];

const buildTotal = (run) => run.importMs + run.buildMs;
// Time for one full pass of the corpus in the long-running process.
const serverPass = (run) => (run.bytes * run.steadyMs) / run.steadyBytes;
const corpusName = (builds) => `${CORPUS_TITLES[builds[0].corpus]} (${num(builds[0].bytes / 1e6)} MB)`;
const perUpdate = (run) => run.warmMs / run.updates;

// A chart per corpus, named `<name>-<corpus>`, with the title `title(runs)`.
const corpusCharts = (runs, charts, name, title, unit, metric, higherIsBetter) =>
	[...Map.groupBy(runs, ({ corpus }) => corpus)].flatMap(([corpus, own]) =>
		barChart(charts, `${name}-${corpus}`, title(own), unit, medianRows(own, metric), higherIsBetter),
	);

// `cold` is the cold start section, which goes after the static build.
function buildSections(builds, charts, cold) {
	const byCorpus = [...Map.groupBy(builds, ({ corpus }) => corpus).values()];

	return [
		'## Static site build\n',
		`Renders every file of a corpus once in a fresh Node.js process, import included, as a static site generator does. The corpora are the ${byCorpus.map((own) => `${corpusName(own)}`).join(' and ')}; picomark was never tuned on the npm READMEs. ${UNBUNDLED_NOTE}\n`,
		...corpusCharts(
			builds,
			charts,
			'static-build',
			(own) => `Static site build: ${CORPUS_TITLES[own[0].corpus]}`,
			'ms',
			buildTotal,
			false,
		),
		...cold,
		'## Long-running server\n',
		'Time for one pass of the corpus once the process is warm, as in a server that stays up.\n',
		...corpusCharts(
			builds,
			charts,
			'server',
			(own) => `Server, one pass: ${CORPUS_TITLES[own[0].corpus]}`,
			'ms',
			serverPass,
			false,
		),
		'## Memory\n',
		'Peak memory of the static build process, Node.js included.\n',
		...corpusCharts(
			builds,
			charts,
			'memory',
			(own) => `Peak memory, static build: ${CORPUS_TITLES[own[0].corpus]}`,
			'MiB',
			(run) => run.peakKiB / MIB,
			false,
		),
		...details('Static build, server and memory details', [
			`Medians of ${rounds(builds)} runs. ${VARIATION_NOTE}`,
			...byCorpus.flatMap((own) => [
				`#### ${corpusName(own)}\n`,
				detailTable(
					own,
					[
						'Total, import included (ms)',
						'Import (ms)',
						'Server pass (ms)',
						'Server speed (MB/s)',
						'Peak memory (MiB)',
						'Held after build (MiB)',
					],
					(runs) => [
						medianOf(runs, buildTotal),
						medianOf(runs, (run) => run.importMs),
						medianOf(runs, serverPass),
						medianOf(runs, (run) => run.steadyBytes / run.steadyMs / 1000),
						medianOf(runs, (run) => run.peakKiB / MIB),
						medianOf(runs, (run) => run.retainedKiB / MIB),
					],
				),
				'',
			]),
		]),
	];
}

const coldTotal = (run) => run.importMs + run.firstMs;

// The npm READMEs are cached as `name@version.md`, with `+` for a scope's `/`.
function coldName({ corpus, file }) {
	if (corpus !== 'npm-readmes') {
		return file;
	}

	const [, name, version] = file.match(/^(.+)@([^@]+)\.md$/);

	return `${name.replace('+', '/')} ${version} README`;
}

const coldFile = ([run]) =>
	`${run.corpus === 'npm-readmes' ? `The ${coldName(run)}` : `\`${run.file}\` from the ${CORPUS_TITLES[run.corpus]}`} (${num(run.bytes / 1000)} kB)`;

function coldSection(colds, charts) {
	const byCorpus = [...Map.groupBy(colds, ({ corpus }) => corpus).values()];

	return [
		`## ${COLD_HEADING}\n`,
		`Imports the library and renders one median-sized file in a fresh Node.js process, as a command-line tool or a serverless function's first request does. Node.js's own startup (${num(median(colds.map((run) => run.bootMs)))} ms) isn't included. ${UNBUNDLED_NOTE}\n`,
		...corpusCharts(
			colds,
			charts,
			'cold-start',
			(own) => `Fresh process: ${coldName(own[0])}`,
			'ms',
			coldTotal,
			false,
		),
		...details('Command-line tool details', [
			`Medians of ${rounds(colds)} runs. ${VARIATION_NOTE}`,
			...byCorpus.flatMap((own) => [
				`#### ${coldFile(own)}\n`,
				detailTable(own, ['Import (ms)', 'First render (ms)', 'Total (ms)'], (runs) => [
					medianOf(runs, (run) => run.importMs),
					medianOf(runs, (run) => run.firstMs),
					medianOf(runs, coldTotal),
				]),
				'',
			]),
		]),
	];
}

function chatSection(runs, charts) {
	const perMessage = (run) => run.warmMs / run.warmMessages;

	return [
		'## Streaming chat responses\n',
		`An AI chat re-renders the answer after every chunk of 3–20 characters as it streams in: first one message right after the import, then ${runs[0].warmMessages} answers of 0.5–8 kB. Only Comark uses a streaming mode; the others re-render the whole text each time.\n`,

		...barChart(
			charts,
			'chat-first',
			'First message, right after import',
			'ms',
			medianRows(runs, (run) => run.firstMs),
			false,
		),
		...barChart(charts, 'chat-warm', 'Later answers, per answer', 'ms', medianRows(runs, perMessage), false),
		...details('Streaming chat details', [
			`Medians of ${rounds(runs)} runs. ${VARIATION_NOTE}`,
			detailTable(
				runs,
				[
					'First message (ms)',
					'Per later answer (ms)',
					'Per update, average (ms)',
					'Slowest 1% of updates (ms)',
				],
				(own) => [
					medianOf(own, (run) => run.firstMs),
					medianOf(own, perMessage),
					medianOf(own, perUpdate),
					medianOf(own, (run) => run.p99Ms),
				],
			),
			'',
		]),
	];
}

const runMBps = (run) => (run.bytes * run.count) / run.warmMs / 1000;
const mbPerSecond = (own) => median(own.map(runMBps));

// One suite: a chart of each contender's median MB/s across inputs, and a table with a row per input.
function suiteSection(suite, runs, charts) {
	const { heading, chart, intro } = SUITES[suite];
	const inputs = [...Map.groupBy(runs, ({ fixture }) => fixture)];
	const contenders = [...new Set(runs.map(({ contender }) => contender))];
	const perInput = new Map(
		contenders.map((contender) => [
			contender,
			inputs.flatMap(([, inputRuns]) => {
				const own = inputRuns.filter((run) => run.contender === contender);

				return own.length ? [mbPerSecond(own)] : [];
			}),
		]),
	);
	const partial = contenders
		.filter((contender) => perInput.get(contender).length < inputs.length)
		.map((contender) => {
			const skipped = Object.entries(suites[suite].skip[contender]).map(
				([fixture, reason]) => `\`${fixture}\` (${reason})`,
			);

			return `${label(contender)} skips ${skipped.join(', ')}, so its median covers ${perInput.get(contender).length} of ${inputs.length} inputs.`;
		});

	return [
		`${heading}\n`,
		`${intro}${partial.length ? ` ${partial.join(' ')}` : ''}\n`,
		...barChart(
			charts,
			suite,
			`${chart}, median across inputs`,
			'MB/s',
			contenders.map((contender) => ({ contender, value: median(perInput.get(contender)) })),
			true,
		),
		...details(`${SUITES[suite].chart}: MB/s per input`, [
			`Medians of ${rounds(runs)} runs. ${VARIATION_NOTE}`,
			table(
				['Input', ...contenders.map(label)],
				inputs.map(([fixture, inputRuns]) => [
					`${fixture} (${num(inputRuns[0].bytes / 1000)} kB)`,
					...contenders.map((contender) => {
						const own = inputRuns.filter((run) => run.contender === contender);

						return own.length ? medianOf(own, runMBps) : 'skipped';
					}),
				]),
			),
			'',
		]),
	];
}

function fixtureSections(runs, charts) {
	const bySuite = Map.groupBy(runs, ({ suite }) => suite);
	const section = (suite) => (bySuite.has(suite) ? suiteSection(suite, bySuite.get(suite), charts) : []);
	const plugins = ['plugins-light', 'plugins-heavy'].filter((suite) => bySuite.has(suite));

	return [
		...(plugins.length
			? [
					'## Plugins\n',
					'Markdown → HTML with one mdast plugin, as sites that add heading IDs or rewrite links run.\n',
					"These sections use small, fixed inputs in a warm process, so their MB/s can't be compared with the corpus numbers above.\n",
					...plugins.flatMap(section),
				]
			: []),
		...section('markdown-output'),
		...section('html-markdown'),
	];
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;

// Marks of the footnotes under the contenders table, by package name.
const FOOTNOTE_MARKS = { '@tanstack/markdown': '\\*', md4x: '‡' };
const tableName = (name) => `${name}${FOOTNOTE_MARKS[name] ?? ''}`;

/** The tables of `footprint.mjs`'s results. */
export function footprintTables({ markdown, html, both = [] }) {
	const note = ({ native, wasm }) => (native && ' (JS only)') || (wasm && ' (with WASM)') || '';

	return [
		table(
			[
				'Contender',
				'Packages (core)',
				'Packages (GFM setup)',
				'Install size (GFM setup)',
				'Bundle min (core)',
				'Bundle min + gzip (core)',
				'Bundle min + gzip (GFM setup)',
				'Native binary',
			],
			markdown.map((row) => [
				tableName(row.name),
				row.corePackages,
				row.gfmPackages,
				mb(row.installBytes),
				kb(row.coreMin) + note(row),
				kb(row.coreGzip) + note(row),
				kb(row.gfmGzip) + note(row),
				row.binaryBytes ? mb(row.binaryBytes) : 'none',
			]),
		),
		'',
		table(
			['HTML → Markdown', 'Packages', 'Install size', 'Bundle min', 'Bundle min + gzip'],
			html.map((row) => [row.name, row.packages, mb(row.bytes), kb(row.min), kb(row.gzip)]),
		),
		...(both.length
			? [
					'',
					table(
						['Markdown ↔ HTML', 'Packages', 'Install size', 'Bundle min', 'Bundle min + gzip'],
						both.map((row) => [row.name, row.packages, mb(row.bytes), kb(row.min), kb(row.gzip)]),
					),
				]
			: []),
	].join('\n');
}

// Display names of footprint entries whose name isn't a contender's.
const FOOTPRINT_LABELS = {
	'@picomark/node': 'picomark (Node.js)',
	'@picomark/node/lite': 'picomark lite (Node.js)',
	'@picomark/browser': 'picomark (browser)',
	'@picomark/browser/lite': 'picomark lite (browser)',
	satteri: 'Sätteri (Rust)',
	md4x: 'md4x (Zig)‡',
	'@tanstack/markdown': 'tanstack-markdown\\*',
};

function footprintSection({ markdown, html, both = [] }, charts) {
	const rows = (entries, value, labels = FOOTPRINT_LABELS) =>
		entries.map((row) => ({ label: labels[row.name] ?? row.name, value: value(row) }));

	return [
		'## Install and bundle size\n',
		'What you ship to browsers (minified and gzipped) and what you install, each with GFM.\n',
		...barChart(
			charts,
			'bundle-size',
			'Browser bundle: Markdown → HTML',
			'kB',
			rows(
				markdown.filter(({ name, native }) => !native && !name.startsWith('@picomark/node')),
				(row) => row.gfmGzip / 1000,
				{ ...FOOTPRINT_LABELS, md4x: 'md4x (Zig, WASM)‡' },
			),
			false,
		),
		...(both.length
			? [
					'One bundle that converts both ways, as an editor that pastes HTML as Markdown ships.\n',
					...barChart(
						charts,
						'bundle-both-ways',
						'Browser bundle: Markdown ↔ HTML',
						'kB',
						rows(both, (row) => row.gzip / 1000),
						false,
					),
				]
			: []),
		...barChart(
			charts,
			'install-size',
			'Install size',
			'MB',
			rows(
				markdown.filter(({ name }) => !name.endsWith('/lite')),
				(row) => row.installBytes / 1e6,
			),
			false,
		),
		...barChart(
			charts,
			'packages',
			'Packages installed, library included',
			'',
			rows(
				markdown.filter(({ name }) => !name.endsWith('/lite')),
				(row) => row.gfmPackages,
			),
			false,
		),
		...details('Install and bundle size details', [
			'Core has no extensions; GFM uses the same plugins as the other sections.\n',
			footprintTables({ markdown, html, both }),
			'',
		]),
	];
}

function contendersSection(byType, env) {
	const contenders = new Set(
		[...byType.values()]
			.flat()
			.map(({ contender }) => contender)
			.filter(Boolean),
	);

	return [
		'## Contenders\n',
		"Markdown → HTML runs with GFM and raw HTML on, in each library's fastest documented setup ([features and setup](../bench/README.md#features)).\n",
		table(
			['Library', 'What it is', 'Version'],
			Object.entries(CONTENDERS)
				.filter(([contender]) => contenders.has(contender))
				.map(([contender, { name, package: pkg, about }]) => [
					name,
					about,
					PICOMARK.has(contender) ? 'this repository' : env.versions[pkg],
				]),
			'llr',
		),
		'',
		...(contenders.has('tanstack-markdown')
			? [
					'\\* Supports only part of CommonMark and GFM, by design: in our tests, it rendered about half of the npm READMEs and 1 in 10 Node.js docs pages visibly differently from unified.\n',
				]
			: []),
		...(contenders.has('md4x')
			? [
					"‡ Its extensions, such as component syntax, math and alerts, can't be turned off, and it handles some autolinks and empty table cells differently. In our tests, it rendered 30 of the 79 npm READMEs (19 of them only because it styles alerts such as `[!NOTE]`) and 36 of the 67 Node.js docs pages (all showing the backslash of `{string\\[]}`) visibly differently from unified.\n",
				]
			: []),
		'These libraries optimize for different goals:',
		'',
		'* **unified** is a general-purpose, micro-packaged ecosystem with async plugins, custom syntax extensions, and a separate hast pipeline;',
		'* **markdown-it**, **markdown-exit**, and **marked** support custom syntax extensions and mature plugin ecosystems (and marked ships a small ~18 kB gzipped bundle);',
		'* **Comark** focuses on component syntax and AI streaming auto-close (disabled here for equal work);',
		'* **Sätteri** is native Rust (faster on raw parsing and cold starts, at the cost of platform-specific binaries or WASM);',
		'* **md4x** is native Zig, with the same trade-offs, and also writes terminal output and plain text;',
		'* **turndown** is a tiny (4.2 kB gzipped) rule-based HTML converter whose speed benchmark runs without GFM tables or task lists.\n',
	];
}

// The fastest library other than picomark's and the native ones by the median of `metric`, lowest first.
function fastestOtherJs(runs, metric) {
	return medianRows(
		runs.filter(({ contender }) => !PICOMARK.has(contender) && !NATIVE.has(contender)),
		metric,
	).toSorted((a, b) => a.value - b.value)[0].contender;
}

// "a–b" from the smallest and largest value, or one value when they round the same.
function span(values, format) {
	const [low, high] = [format(Math.min(...values)), format(Math.max(...values))];

	return low === high ? low : `${low}–${high}`;
}

// Highlights over every corpus in `runs`: values per corpus, in the order of `corpora`, and ratios as ranges.
function perCorpus(runs) {
	const groups = [...Map.groupBy(runs, ({ corpus }) => corpus).values()];
	const values = (contender, metric) => groups.map((own) => medianFor(own, contender, metric));

	return {
		titles: groups.map(([{ corpus }]) => `the ${CORPUS_TITLES[corpus]}`),
		names: groups.map(([{ corpus }]) => `the ${CORPUS_TITLES[corpus]}`).join(' and '),
		ms: (contender, metric) => `${values(contender, metric).map(num).join(' and ')} ms`,
		ratios: (slower, faster, metric) => values(slower, metric).map((value, i) => value / values(faster, metric)[i]),
		// The fastest other JavaScript library of each corpus, once each.
		fastest: (metric) => [...new Set(groups.map((own) => fastestOtherJs(own, metric)))],
	};
}

// Two significant digits, with the same decimals at both ends of a range: 4.0–4.2×, not 4–4.2×.
const timesSpan = (ratios) => `${span(ratios, (ratio) => (ratio < 10 ? ratio.toFixed(1) : ratio.toFixed(0)))}×`;
const fastestNote = (contenders) =>
	contenders.length > 1
		? 'the fastest other JavaScript libraries on each corpus'
		: 'the fastest other JavaScript library';

function summarySection(byType) {
	const lines = [];
	const builds = byType.get('build');

	if (builds) {
		const { titles, names, ms, ratios, fastest } = perCorpus(builds);
		const faster = (metric) => (contender) =>
			`${timesSpan(ratios(contender, 'picomark', metric))} faster than ${label(contender)}`;
		const compared = [...new Set([...fastest(buildTotal), 'markdown-it', 'marked', 'unified'])].map(
			faster(buildTotal),
		);
		const server = ratios('satteri', 'picomark', serverPass);
		let comparison = `It's level with Sätteri (Rust), at ${ms('satteri', serverPass)}`;

		// Unless it's level on every corpus, the difference in percent per corpus.
		if (!server.every((ratio) => Math.max(ratio, 1 / ratio) <= LEVEL)) {
			const percent = (ratio) => `${Math.round((Math.max(ratio, 1 / ratio) - 1) * 100)}%`;
			const byCorpus = (word) =>
				server.map((ratio, i) => `${percent(ratio)}${i ? '' : ` ${word}`} on ${titles[i]}`).join(' and ');

			if (server.every((ratio) => ratio < 1)) {
				comparison = `Sätteri (Rust) is ${byCorpus('faster')} (${ms('satteri', serverPass)})`;
			} else if (server.every((ratio) => ratio > 1)) {
				comparison = `It's ${byCorpus('faster')} than Sätteri (Rust) (${ms('satteri', serverPass)})`;
			} else {
				comparison = `Against Sätteri (Rust), at ${ms('satteri', serverPass)}: ${server.map((ratio, i) => `${ratio < 1 ? 'Sätteri' : 'picomark'} is ${percent(ratio)} faster on ${titles[i]}`).join(', ')}`;
			}
		}

		lines.push(
			`- **Static site build:** picomark renders ${names} in **${ms('picomark', buildTotal)}**, import included: ${compared.slice(0, -1).join(', ')} and ${compared.at(-1)}. Of the native libraries, ${label('md4x')} takes ${ms('md4x', buildTotal)} and Sätteri (Rust) ${ms('satteri', buildTotal)}.`,
			`- **Long-running server:** **${ms('picomark', serverPass)}** per pass: ${fastest(serverPass).map(faster(serverPass)).join(' and ')}, ${fastestNote(fastest(serverPass))}. ${comparison}, and ${label('md4x')} takes ${ms('md4x', serverPass)}.`,
			`- **Already on unified:** swapping in only picomark's parser makes the static build ${timesSpan(ratios('unified', 'picomark-compat', buildTotal))} faster and the server ${timesSpan(ratios('unified', 'picomark-compat', serverPass))} faster, with the same HTML.`,
		);
	}

	const colds = byType.get('cold');

	if (colds) {
		const { ms, fastest } = perCorpus(colds);
		const others = fastest(coldTotal);

		lines.push(
			`- **One file in a fresh process:** **${ms('picomark', coldTotal)}** for picomark, ${others.map((contender) => `${ms(contender, coldTotal)} for ${label(contender)}`).join(' and ')}, ${fastestNote(others)}, ${ms('md4x', coldTotal)} for ${label('md4x')} and ${ms('satteri', coldTotal)} for Sätteri (Rust).`,
		);
	}

	const picomark = byType.get('equivalence')?.find(({ contender }) => contender === 'picomark');

	if (picomark) {
		const inputs =
			picomark.equivalent === picomark.files
				? `all ${picomark.files}`
				: `${picomark.equivalent} of ${picomark.files}`;

		lines.push(
			`- **Same output:** picomark's HTML matches remark's on ${inputs} inputs: both corpora and four fixtures, compared as parsed HTML.`,
		);
	}

	const footprint = byType.get('footprint')?.[0];

	if (footprint) {
		const gzip = (name) => kb(footprint.markdown.find((row) => row.name === name).gfmGzip);
		const picomarkGzip = footprint.markdown.find(({ name }) => name === '@picomark/browser').gfmGzip;
		// Native libraries' bundles leave out their binary or WebAssembly, so they don't count.
		const smaller = footprint.markdown
			.filter(({ name, native, gfmGzip }) => !name.startsWith('@picomark/') && !native && gfmGzip < picomarkGzip)
			.toSorted((a, b) => a.gfmGzip - b.gfmGzip)
			.map(({ name, gfmGzip }) => `${FOOTPRINT_LABELS[name] ?? name} (${kb(gfmGzip)})`);
		const others = smaller.length
			? `Only ${smaller.join(' and ')} ${smaller.length > 1 ? 'are' : 'is'} smaller`
			: 'No other JavaScript library is smaller';

		lines.push(
			`- **Bundle size:** in browsers, picomark is ${gzip('@picomark/browser')} minified and gzipped with GFM, and picomark lite ${gzip('@picomark/browser/lite')}. ${others}; markdown-it is ${gzip('markdown-it')} and unified ${gzip('unified')}.`,
		);
	}

	const chat = byType.get('chat');

	if (chat) {
		const other = fastestOtherJs(chat, perUpdate);
		const slowest = medianFor(chat, 'picomark', (run) => run.p99Ms);

		lines.push(
			`- **Streaming chat:** re-rendering a streaming answer takes picomark ${num(medianFor(chat, 'picomark', perUpdate))} ms per update on average, against ${num(medianFor(chat, other, perUpdate))} ms for ${label(other)}, the fastest other JavaScript library, ${num(medianFor(chat, 'md4x', perUpdate))} ms for ${label('md4x')} and ${num(medianFor(chat, 'satteri', perUpdate))} ms for Sätteri (Rust). Its slowest 1% of updates take ${num(slowest)} ms, ${slowest < FRAME_MS ? 'within' : 'more than'} a ${FRAME_MS} ms frame.`,
		);
	}

	return lines.length ? ['## Highlights\n', ...lines, ''] : [];
}

function environmentLine(byType, env) {
	const timed = byType.get('build') ?? byType.get('chat');
	const fixtures = byType.get('fixture');
	const colds = byType.get('cold');
	const counts = [
		timed && `median of ${rounds(timed)} runs`,
		colds && `${rounds(colds)} for cold start`,
		fixtures && `${rounds(fixtures)} for the plugin, Markdown → Markdown and HTML → Markdown inputs`,
	].filter(Boolean);

	return `> ${env.cpu} (${env.cores} cores, ${env.logicalCpus} threads), Linux, Node.js ${env.node}, ${env.date.slice(0, 10)}, ${counts.join(', ')}. Absolute numbers vary by machine, so compare ratios. Methodology and setup: [bench/README.md](../bench/README.md).\n`;
}

/** Generates `docs/benchmarks.md` markdown and its charts (SVG by name) for a run's JSONL text. */
export function report(jsonl) {
	const records = jsonl
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line));
	const byType = Map.groupBy(records, ({ type }) => type);
	const charts = new Map();
	const [env] = byType.get('env');
	const output = [
		'# Benchmarks\n',
		environmentLine(byType, env),
		...summarySection(byType),
		...contendersSection(byType, env),
	];

	if (byType.has('build')) {
		output.push(
			...buildSections(
				byType.get('build'),
				charts,
				byType.has('cold') ? coldSection(byType.get('cold'), charts) : [],
			),
		);
	}

	if (byType.has('footprint')) {
		output.push(...footprintSection(byType.get('footprint')[0], charts));
	}

	if (byType.has('chat')) {
		output.push(...chatSection(byType.get('chat'), charts));
	}

	if (byType.has('fixture')) {
		output.push(...fixtureSections(byType.get('fixture'), charts));
	}

	return { markdown: output.join('\n'), charts };
}

if (import.meta.main) {
	const { markdown, charts } = report(readFileSync(process.argv[2], 'utf8'));

	if (!process.argv.includes('--write')) {
		console.log(markdown);
	} else {
		// The charts folder only holds generated charts, so charts from older runs are removed.
		rmSync(CHARTS, { recursive: true, force: true });
		mkdirSync(CHARTS, { recursive: true });
		writeFileSync(OUTPUT, markdown);

		for (const [name, svg] of charts) {
			writeFileSync(new URL(`${name}.svg`, CHARTS), svg);
		}
	}
}
