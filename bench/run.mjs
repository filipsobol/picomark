import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { footprint } from './footprint.mjs';
import { chatMessages } from './lib/chat.mjs';
import { markdown, streaming, suites } from './lib/contenders.mjs';
import { corpora, corpusPaths, ensureCorpus } from './lib/corpus.mjs';
import { fixtures, readFixture } from './lib/fixtures.mjs';
import { report } from './report.mjs';

const ROUNDS = 10;
// Cold starts are cheap, so they get more rounds.
const COLD_ROUNDS = 20;
// The fixture suites run 4 rounds to keep a full run short.
const FIXTURE_ROUNDS = 4;
// Caps each fixture-suite process's timed batch, so slower contenders time fewer documents than the fixture's count.
const BUDGET_MS = 500;
// Steady state in the build process, after the one-pass build.
const WARMUP_MS = 500;
const STEADY_MS = 1500;
// Chat chunks: a documented guess at what streaming APIs and UIs deliver per update.
const MIN_CHUNK = 3;
const MAX_CHUNK = 20;
const CORPUS_WORKLOADS = ['build', 'cold-start', 'chat', 'equivalence'];
const RUNS = new URL('../scratch/bench-runs/', import.meta.url);
const CPUS = '/sys/devices/system/cpu/';

// Seeded PRNG (mulberry32), so every contender in a round renders the corpus in the same order.
function random(seed) {
	let state = seed;

	return () => {
		state = (state + 0x6d2b79f5) | 0;

		let t = Math.imul(state ^ (state >>> 15), 1 | state);

		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function shuffled(items, seed) {
	const next = random(seed);
	const result = [...items];

	for (let i = result.length - 1; i > 0; i--) {
		const j = Math.floor(next() * (i + 1));

		[result[i], result[j]] = [result[j], result[i]];
	}

	return result;
}

// Chunk boundaries for one message, never inside a surrogate pair.
function chunkEnds(text, next) {
	const ends = [];

	for (let end = 0; end < text.length;) {
		end = Math.min(text.length, end + MIN_CHUNK + Math.floor(next() * (MAX_CHUNK - MIN_CHUNK + 1)));

		if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800) {
			end++;
		}

		ends.push(end);
	}

	return ends;
}

const script = (name) => fileURLToPath(new URL(`measure/${name}`, import.meta.url));

function takeSample(args, label, input) {
	const child = spawnSync(process.execPath, args, {
		input,
		encoding: 'utf8',
		stdio: ['pipe', 'pipe', 'inherit'],
	});

	if (child.error) {
		throw child.error;
	}

	if (child.status !== 0) {
		throw new Error(`${label}: ${child.signal ?? child.status}`);
	}

	return JSON.parse(child.stdout);
}

function environment() {
	const governors = new Set(
		readdirSync(CPUS)
			.filter((name) => /^cpu\d+$/.test(name))
			.map((cpu) => {
				try {
					return readFileSync(`${CPUS}${cpu}/cpufreq/scaling_governor`, 'utf8').trim();
				} catch {
					return 'unavailable';
				}
			}),
	);

	const { dependencies } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
	const version = (name) =>
		JSON.parse(readFileSync(new URL(`node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;

	return {
		type: 'env',
		date: new Date().toISOString(),
		cpu: cpus()[0].model,
		// Physical cores of one CPU socket.
		cores: Number(readFileSync('/proc/cpuinfo', 'utf8').match(/^cpu cores\s*:\s*(\d+)$/m)[1]),
		logicalCpus: cpus().length,
		cpusAllowed: readFileSync('/proc/self/status', 'utf8').match(/^Cpus_allowed_list:\s+(.+)$/m)[1],
		governor: [...governors].join(', '),
		kernel: release(),
		node: process.version,
		versions: Object.fromEntries(Object.keys(dependencies).map((name) => [name, version(name)])),
		commit: execFileSync('git', ['describe', '--always', '--dirty'], { encoding: 'utf8' }).trim(),
	};
}

// `node run.mjs [workload…] [--rounds n]` runs only the named workloads, and `--rounds` overrides every round count.
const { values, positionals } = parseArgs({ allowPositionals: true, options: { rounds: { type: 'string' } } });
const workloads = [...CORPUS_WORKLOADS, ...Object.keys(suites), 'footprint'];
const unknown = positionals.filter((name) => !workloads.includes(name));

if (unknown.length) {
	throw new Error(`Unknown workload: ${unknown.join(', ')}. Workloads: ${workloads.join(', ')}`);
}

const selected = positionals.length ? positionals : workloads;
const roundsOverride = values.rounds === undefined ? undefined : Number(values.rounds);

// The CV needs two rounds.
if (roundsOverride !== undefined && !(Number.isInteger(roundsOverride) && roundsOverride >= 2)) {
	throw new Error(`--rounds must be an integer of at least 2, not ${values.rounds}`);
}

const rounds = (count) => roundsOverride ?? count;
const order = (names, round) => (round % 2 ? names.toReversed() : names);

mkdirSync(RUNS, { recursive: true });

const output = new URL(`${new Date().toISOString().replaceAll(':', '-')}.jsonl`, RUNS);
const record = (entry) => appendFileSync(output, JSON.stringify(entry) + '\n');
const started = performance.now();

console.error(`Raw results: ${fileURLToPath(output)}`);
record(environment());

const markdownContenders = Object.keys(markdown);

if (CORPUS_WORKLOADS.some((name) => selected.includes(name))) {
	for (const corpus of corpora) {
		await ensureCorpus(corpus);
	}
}

if (selected.includes('build')) {
	for (const corpus of corpora) {
		for (let round = 0; round < rounds(ROUNDS); round++) {
			const paths = shuffled(corpusPaths(corpus), round);

			for (const contender of order(markdownContenders, round)) {
				const args = ['--expose-gc', script('build.mjs'), contender, WARMUP_MS, STEADY_MS, ...paths];
				const sample = takeSample(args, `${corpus}/${contender}`);

				record({ type: 'build', corpus, contender, round, files: paths.length, ...sample });
			}
		}
	}
}

if (selected.includes('cold-start')) {
	for (const corpus of corpora) {
		const files = corpusPaths(corpus)
			.map((path) => ({ path, bytes: statSync(path).size }))
			.sort((a, b) => a.bytes - b.bytes);
		const { path, bytes } = files[(files.length - 1) >> 1];

		for (let round = 0; round < rounds(COLD_ROUNDS); round++) {
			for (const contender of order(markdownContenders, round)) {
				const sample = takeSample([script('cold.mjs'), contender, path], `${corpus}/${contender}`);

				record({ type: 'cold', corpus, file: basename(path), bytes, contender, round, ...sample });
			}
		}
	}
}

if (selected.includes('chat')) {
	const [first, ...rest] = await chatMessages();

	for (let round = 0; round < rounds(ROUNDS); round++) {
		// The first message is always the chat fixture, so the cold numbers compare across rounds.
		const next = random(round);
		const messages = [first, ...shuffled(rest, round)].map((text) => ({ text, ends: chunkEnds(text, next) }));
		const input = JSON.stringify(messages);

		for (const contender of order(Object.keys(streaming), round)) {
			const sample = takeSample([script('stream.mjs'), contender], `chat/${contender}`, input);

			record({ type: 'chat', contender, round, ...sample });
		}
	}
}

if (selected.includes('equivalence')) {
	const child = spawnSync(process.execPath, [script('equivalence.mjs')], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit'],
	});

	if (child.status !== 0) {
		throw new Error(`equivalence: ${child.signal ?? child.status}`);
	}

	for (const line of child.stdout.trim().split('\n')) {
		record({ type: 'equivalence', ...JSON.parse(line) });
	}
}

for (const [suite, { fixtures: fixtureNames, contenders, skip = {} }] of Object.entries(suites)) {
	if (!selected.includes(suite)) {
		continue;
	}

	const running = (fixture) => Object.keys(contenders).filter((contender) => !skip[contender]?.[fixture]);

	for (const { name, iterations } of fixtures.filter((fixture) => fixtureNames.includes(fixture.name))) {
		const source = await readFixture(name);
		const bytes = Buffer.byteLength(source);

		for (let round = 0; round < rounds(FIXTURE_ROUNDS); round++) {
			for (const contender of order(running(name), round)) {
				const args = [script('sample.mjs'), suite, contender, iterations, BUDGET_MS];
				const sample = takeSample(args, `${name}/${contender}`, source);

				record({ type: 'fixture', suite, fixture: name, bytes, contender, round, ...sample });
			}
		}
	}
}

if (selected.includes('footprint')) {
	record({ type: 'footprint', ...(await footprint()) });
}

record({ type: 'done', minutes: (performance.now() - started) / 60000 });
console.log(report(readFileSync(output, 'utf8')).markdown);
