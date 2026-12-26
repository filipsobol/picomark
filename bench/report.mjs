// Results from a run's raw JSONL. `node report.mjs <run.jsonl>` prints them; with `--write` it writes
// `../docs/benchmarks.md`, its charts to `../docs/public/benchmarks/`, and the description of the chart in `../README.md`.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { renderChart } from './lib/chart.mjs';
import { suites } from './lib/contenders.mjs';

const MIB = 1024;
const PICOMARK = new Set(['picomark', 'picomark-lite', 'picomark-compat']);
const NATIVE = new Set(['satteri', 'md4x']);
const HIGH_CV = 0.05;
const VARIATION_NOTE = '† varied by more than 5% between runs.\n';
const CORPUS_TITLES = { node: 'Node.js docs', 'npm-readmes': 'npm READMEs' };
const CORPUS_SOURCES = { node: 'the Node.js docs', 'npm-readmes': 'the READMEs of popular npm packages' };
const OUTPUT = new URL('../docs/benchmarks.md', import.meta.url);
const CHARTS = new URL('../docs/public/benchmarks/', import.meta.url);
const README = new URL('../README.md', import.meta.url);
const README_CHART = 'public/benchmarks/static-build-node.svg)';
// npm can't show relative images.
const README_DOCS = 'https://raw.githubusercontent.com/filipsobol/picomark/main/docs/';
// picomark's bars, such as `picomark lite`, `unified + picomark` and `picomark (browser)`.
const highlighted = (text) => text.includes('picomark');

// Every contender's display name and npm package, in the order of the contenders table. `footnote` is a limitation that
// readers should know before they compare it.
const CONTENDERS = {
	picomark: { name: 'picomark', package: '@picomark/node' },
	'picomark-lite': { name: 'picomark lite', package: '@picomark/node' },
	'picomark-compat': { name: 'unified + picomark', package: '@picomark/node' },
	satteri: { name: 'Sätteri (Rust)', package: 'satteri' },
	md4x: {
		name: 'md4x (Zig)',
		package: 'md4x',
		footnote:
			"md4x's extensions, such as math and alerts, can't be turned off. In our tests, 30 of the 79 npm READMEs and 36 of the 67 Node.js docs pages looked different than with unified, mostly because it styles alerts and shows the backslash of escaped brackets.",
	},
	'markdown-exit': { name: 'markdown-exit', package: 'markdown-exit' },
	'markdown-it': { name: 'markdown-it', package: 'markdown-it' },
	marked: { name: 'marked', package: 'marked' },
	comark: { name: 'comark', package: 'comark' },
	'tanstack-markdown': {
		name: 'tanstack-markdown',
		package: '@tanstack/markdown',
		footnote:
			'tanstack-markdown supports only part of CommonMark and GFM, by design. In our tests, about half of the npm READMEs and 1 in 10 Node.js docs pages looked different than with unified.',
	},
	unified: { name: 'unified', package: 'unified' },
	turndown: { name: 'turndown', package: 'turndown' },
	'node-html-markdown': { name: 'node-html-markdown', package: 'node-html-markdown' },
};
// Headings and introductions of the fixture suites.
const SUITES = {
	'plugins-light': {
		heading: '### Light plugin',
		chart: 'Plugin changing headings',
		intro: 'The plugin moves every heading one level deeper, so it changes only a few nodes.',
	},
	'plugins-heavy': {
		heading: '### Heavy plugin',
		chart: 'Plugin visiting every node',
		intro: 'The plugin visits and counts every node, without changing any.',
	},
	'markdown-output': {
		heading: '## Markdown → Markdown',
		chart: 'Markdown → Markdown',
		intro: 'This benchmark parses Markdown and writes it back, as a formatter does. picomark and unified write almost the same Markdown, while comark has its own style.',
	},
	'html-markdown': {
		heading: '## HTML → Markdown',
		chart: 'HTML → Markdown',
		intro: 'This benchmark converts saved web pages, such as a Wikipedia article and a GitHub page, to Markdown. turndown and node-html-markdown write Markdown in their own style, and turndown does less work, as it writes tables, task lists and strikethrough as plain text.',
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
// `num` without thousands separators, for charts.
const rawNum = (value) => (value >= 100 ? Math.round(value) : Number(value.toPrecision(2)));

// The median of `metric` over `runs`, marked with † when it varied by more than 5% between rounds.
function medianOf(runs, metric) {
	const values = runs.map(metric);

	return `${num(median(values))}${cv(values) > HIGH_CV ? ' †' : ''}`;
}

// Horizontal bar chart of medians per contender, sorted best-first. Stores the SVG as `charts[name]` and returns the image.
// Leave `unit` empty for plain counts.
function barChart(charts, name, title, unit, rows, higherIsBetter) {
	const sorted = rows.toSorted((a, b) => (higherIsBetter ? b.value - a.value : a.value - b.value));
	const labels = sorted.map((row) => row.label ?? label(row.contender));
	const values = sorted.map(({ value }) => rawNum(value));
	const scale = `${unit ? `${unit}, ` : ''}${higherIsBetter ? 'higher' : 'lower'} is better`;
	const description = `${title} (${scale}): ${labels.map((text, i) => `${text} ${values[i]}`).join(', ')}`;
	const [heading, ...rest] = title.split(', ');

	charts.set(
		name,
		renderChart({
			title: heading,
			subtitle: [...rest, scale].join(' · '),
			description,
			rows: labels.map((text, i) => ({ label: text, value: values[i], own: highlighted(text) })),
		}),
	);

	return [`![${description}](public/benchmarks/${name}.svg)`, ''];
}

const rounds = (runs) => new Set(runs.map(({ round }) => round)).size;
const byContender = (runs) => [...Map.groupBy(runs, ({ contender }) => contender)];
const medianRows = (runs, metric) =>
	byContender(runs).map(([contender, own]) => ({ contender, value: median(own.map(metric)) }));
const medianFor = (runs, contender, metric) => median(runs.filter((run) => run.contender === contender).map(metric));

// `rows` are arrays of cells. Only the first column is left-aligned.
function table(header, rows) {
	return [header, header.map((_, i) => (i === 0 ? '---' : '---:')), ...rows]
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
		`This benchmark measures how long a static site generator spends on Markdown: a new Node.js process imports the library and renders every file once. We use two sets of files: ${byCorpus.map(([{ corpus, files, bytes }]) => `${CORPUS_SOURCES[corpus]} (${files} files, ${num(bytes / 1e6)} MB)`).join(' and ')}.\n`,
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
		'This benchmark renders the same files in a process that has been running for a while, as on a server. JavaScript libraries are faster here, because the engine has optimized their code by then. The time is for rendering every file once.\n',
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
		'The charts show the most memory that the process of the static site build used, including Node.js itself.\n',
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
function coldName(file) {
	const [, name, version] = file.match(/^(.+)@([^@]+)\.md$/);

	return `${name.replace('+', '/')} ${version}`;
}

const coldFile = ([run]) =>
	`${run.corpus === 'npm-readmes' ? `The ${coldName(run.file)} README` : `\`${run.file}\` from the ${CORPUS_TITLES[run.corpus]}`} (${num(run.bytes / 1000)} kB)`;

function coldSection(colds, charts) {
	const byCorpus = [...Map.groupBy(colds, ({ corpus }) => corpus).values()];

	return [
		'## Command-line tools and serverless functions\n',
		"A new Node.js process imports the library and renders one file, as a command-line tool does, or a serverless function for its first request. The file is the median-sized one of each set. Node.js's own startup isn't included. The libraries aren't bundled, which slows down those made of many files, such as unified.\n",
		...corpusCharts(
			colds,
			charts,
			'cold-start',
			(own) => `One file: ${CORPUS_TITLES[own[0].corpus]}, ${num(own[0].bytes / 1000)} kB`,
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
		`An AI chat shows the answer while it's being written, so it renders the text again each time a few more characters arrive. We stream one message right after the import, and then ${runs[0].warmMessages} more. comark updates its previous result, while the other libraries render the whole text each time.\n`,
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
	const skipped = Object.entries(suites[suite].skip ?? {})
		.filter(([contender]) => perInput.has(contender))
		.flatMap(([contender, fixtures]) =>
			Object.entries(fixtures).map(
				([fixture, reason]) => ` ${label(contender)} skips the \`${fixture}\` page, as it takes ${reason}.`,
			),
		);

	return [
		`${heading}\n`,
		`${intro}${skipped.join('')}\n`,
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
					'These benchmarks convert Markdown to HTML and run a plugin that changes the parsed document on the way. They include only the libraries whose plugins can do that, so that all of them run the same plugin.\n',
					"From here on, we convert a few fixed inputs many times and measure speed, so higher is better. These numbers can't be compared with the ones above.\n",
					...plugins.flatMap(section),
				]
			: []),
		...section('markdown-output'),
		...section('html-markdown'),
	];
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;

/** The tables of `footprint.mjs`'s results. */
export function footprintTables({ markdown, html, both = [] }) {
	const note = ({ native, wasm }) => (native && ' (JS only)') || (wasm && ' (with WASM)') || '';

	return [
		table(
			[
				'Library',
				'Packages (core)',
				'Packages (GFM setup)',
				'Install size (GFM setup)',
				'Bundle min (core)',
				'Bundle min + gzip (core)',
				'Bundle min + gzip (GFM setup)',
				'Native binary',
			],
			markdown.map((row) => [
				row.name,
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
	md4x: 'md4x (Zig)',
	'@tanstack/markdown': 'tanstack-markdown',
};

function footprintSection({ markdown, html, both = [] }, charts) {
	const rows = (entries, value, labels = FOOTPRINT_LABELS) =>
		entries.map((row) => ({ label: labels[row.name] ?? row.name, value: value(row) }));

	return [
		'## Install and bundle size\n',
		'This chart shows what visitors of a page download, minified and gzipped, when it renders Markdown in the browser.\n',
		...barChart(
			charts,
			'bundle-size',
			'Browser bundle: Markdown → HTML',
			'kB',
			rows(
				markdown.filter(({ name, native }) => !native && !name.startsWith('@picomark/node')),
				(row) => row.gfmGzip / 1000,
				{ ...FOOTPRINT_LABELS, md4x: 'md4x (Zig, WASM)' },
			),
			false,
		),
		...(both.length
			? [
					'This chart shows the same for a page that also turns HTML back into Markdown, as an editor does.\n',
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
		'The last two charts show what npm installs, with all dependencies.\n',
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
			'Packages installed',
			'',
			rows(
				markdown.filter(({ name }) => !name.endsWith('/lite')),
				(row) => row.gfmPackages,
			),
			false,
		),
		...details('Install and bundle size details', [
			'"Core" is the library alone. "GFM setup" adds the plugins it needs for GitHub Flavored Markdown, as in all benchmarks.\n',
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

	if (contenders.size === 0) {
		return [];
	}

	const included = Object.entries(CONTENDERS).filter(([contender]) => contenders.has(contender));

	return [
		'## Contenders\n',
		'Each library runs in its fastest documented setup, with GitHub Flavored Markdown and raw HTML turned on.\n',
		table(
			['Library', 'Version'],
			included.map(([contender, { name, package: pkg, footnote }]) => [
				footnote ? `${name}[^${contender}]` : name,
				PICOMARK.has(contender) ? 'this repository' : env.versions[pkg],
			]),
		),
		'',
		'picomark is in the results three times:\n',
		'- **picomark** is `markdownToHtml` from `@picomark/node`, with support for all [plugins](plugins.md).',
		"- **picomark lite** is the smaller `@picomark/node/lite`. It gives the same HTML, but can't run document plugins. See [which import should I use?](getting-started.md#which-import-should-i-use)",
		'- **unified + picomark** is unified with only its parser replaced by picomark, so you can keep your remark and rehype plugins. See [migrating from unified](migrating.md#step-1-replace-the-parser).\n',
		'Sätteri and md4x are native libraries, written in Rust and Zig. They are faster than picomark in most of these benchmarks, but need a binary for each platform, or WebAssembly. turndown and node-html-markdown only convert HTML to Markdown.\n',
	];
}

// Their definitions go at the end of the page, where they're shown.
const footnotes = () =>
	Object.entries(CONTENDERS)
		.filter(([, { footnote }]) => footnote)
		.map(([contender, { footnote }]) => `[^${contender}]: ${footnote}\n`);

// The fastest library other than picomark's and the native ones by the median of `metric`, lowest first.
function fastestOtherJs(runs, metric) {
	return medianRows(
		runs.filter(({ contender }) => !PICOMARK.has(contender) && !NATIVE.has(contender)),
		metric,
	).toSorted((a, b) => a.value - b.value)[0].contender;
}

// How many times faster picomark is than the contender that `other` picks for each corpus, on average over the corpora.
function timesFaster(runs, contender, other, metric) {
	const ratios = [...Map.groupBy(runs, ({ corpus }) => corpus).values()].map(
		(own) => medianFor(own, other(own), metric) / medianFor(own, contender, metric),
	);

	return `~${num(mean(ratios))}×`;
}

function highlightsSection(byType) {
	const builds = byType.get('build');
	const footprint = byType.get('footprint')?.[0];
	const picomark = byType.get('equivalence')?.find(({ contender }) => contender === 'picomark');
	const lines = [];

	if (builds) {
		const unified = () => 'unified';
		const compare = (metric) =>
			`${timesFaster(builds, 'picomark', (own) => fastestOtherJs(own, metric), metric)} faster than the next fastest JavaScript library, and ${timesFaster(builds, 'picomark', unified, metric)} faster than unified.`;

		lines.push(
			`- **Static site build:** picomark is ${compare(buildTotal)}`,
			`- **Long-running server:** picomark is ${compare(serverPass)}`,
			// Not computed, so check it after each run.
			'- **Native libraries:** Sätteri (Rust) and md4x (Zig) are faster than picomark in both.',
			`- **Already on unified?** Replacing only its parser with picomark makes builds ${timesFaster(builds, 'picomark-compat', unified, buildTotal)} faster, with the same HTML.`,
		);
	}

	if (footprint) {
		const size = (name) => `${num(footprint.markdown.find((row) => row.name === name).gfmGzip / 1000)} kB`;

		lines.push(
			`- **Bundle size:** ${size('@picomark/browser')} minified and gzipped, or ${size('@picomark/browser/lite')} for picomark lite. tanstack-markdown is ${size('@tanstack/markdown')}, marked ${size('marked')}, markdown-it ${size('markdown-it')} and unified ${size('unified')}.`,
		);
	}

	if (picomark) {
		lines.push(
			`- **Same output:** the HTML has the same structure and text as unified's for ${picomark.equivalent} of ${picomark.files} test files.`,
		);
	}

	return lines.length ? ['## Highlights\n', ...lines, ''] : [];
}

const setupSection = (env) => [
	'## Setup\n',
	`The benchmarks were measured on ${env.date.slice(0, 10)} on an ${env.cpu.replace(/ \d+-Core Processor$/, '')} with Linux and Node.js ${env.node}. Each library ran several times, in a new process each time, and the results are medians. See the [benchmark's README](../bench/README.md) for the details, and to run it yourself.\n`,
];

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
		'This page shows how fast picomark and other Markdown libraries are, how much memory they use, and how big they are. The times depend on the computer, so compare the libraries with each other rather than the exact numbers.\n',
		...highlightsSection(byType),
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

	output.push(...setupSection(env), ...footnotes());

	return { markdown: output.join('\n'), charts };
}

// Gives the chart in the README the description that it has in `markdown`.
function updateReadme(markdown) {
	const image = markdown.split('\n').find((line) => line.endsWith(README_CHART));

	// Runs without the static site build have no such chart.
	if (!image) {
		return;
	}

	const lines = readFileSync(README, 'utf8')
		.split('\n')
		.map((line) => (line.endsWith(README_CHART) ? image.replace('](', `](${README_DOCS}`) : line));

	writeFileSync(README, lines.join('\n'));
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
		updateReadme(markdown);

		for (const [name, svg] of charts) {
			writeFileSync(new URL(`${name}.svg`, CHARTS), svg);
		}
	}
}
