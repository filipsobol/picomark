// Long fuzz campaigns: `pnpm fuzz [--seeds 1-5] [--count n] [--only markdown,html] [--timeout seconds]`.
// Each fuzzer and seed runs in its own process with a memory cap and a hard timeout. Failures are minimized and
// printed with their seed and index, so `fuzz(name, seed, index + 1)` in fuzz.ts reproduces them.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fuzz, fuzzers } from './fuzz.ts';
import { speed } from './speed.ts';
import type { Failure } from './fuzz.ts';

// Inputs per fuzzer and seed by default: 1 to 5 seconds each.
const COUNTS: Record<string, number> = {
	markdown: 100_000,
	remark: 10_000,
	html: 40_000,
	trees: 20_000,
	paths: 100_000,
	edits: 40_000,
	escape: 40_000,
	safePlugins: 20_000,
	idempotent: 50_000,
	lineEndings: 60_000,
	positions: 300_000,
	syntax: 50_000,
	syntaxTrees: 20_000,
	syntaxHtml: 40_000,
	mathml: 20_000,
	mathmlHeadings: 100_000,
	exceptions: 10_000,
	speed: 300,
};
// Fuzzers that only campaigns run, not `pnpm test`.
const CAMPAIGN_ONLY = ['speed'];
// Distinct failing inputs printed per fuzzer and seed.
const SHOWN_GROUPS = 20;

const args = process.argv.slice(2);

if (args[0] === '--child') {
	const [name, seed, count] = args.slice(1);
	// Speed findings also go to stderr as they're found, which the parent prints if the run times out.
	const report = (failure: Failure & { index: number }) =>
		process.stderr.write(
			`found at index ${failure.index}: ${failure.problem}; input ${JSON.stringify(failure.input)}\n`,
		);
	const failures =
		name === 'speed' ? speed(Number(seed), Number(count), report) : fuzz(name, Number(seed), Number(count));

	process.stdout.write(JSON.stringify(failures));
} else {
	const option = (name: string) => {
		const index = args.indexOf('--' + name);

		return index === -1 ? undefined : args[index + 1];
	};

	const seeds = parseSeeds(option('seeds') ?? '1-5');
	const only = option('only')?.split(',') ?? [...Object.keys(fuzzers), ...CAMPAIGN_ONLY];
	const timeout = Number(option('timeout') ?? 600) * 1000;
	let total = 0;

	for (const name of only) {
		if (!fuzzers[name] && !CAMPAIGN_ONLY.includes(name)) {
			throw new Error(`unknown fuzzer ${name}; known: ${[...Object.keys(fuzzers), ...CAMPAIGN_ONLY].join(', ')}`);
		}

		for (const seed of seeds) {
			const count = Number(option('count') ?? COUNTS[name]);
			const start = performance.now();
			const child = spawnSync(
				process.execPath,
				[
					...process.execArgv,
					'--max-old-space-size=2048',
					fileURLToPath(import.meta.url),
					'--child',
					name,
					String(seed),
					String(count),
				],
				{ encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024 },
			);
			const time = ((performance.now() - start) / 1000).toFixed(0) + ' s';

			if (child.status !== 0) {
				total++;
				console.log(
					`${name} seed ${seed}: crashed or timed out after ${time} (${child.signal ?? child.status})`,
				);

				if (child.stderr) {
					console.log(child.stderr.slice(0, 20_000));
				}

				continue;
			}

			const failures = JSON.parse(child.stdout) as (Failure & { index: number })[];

			total += failures.length;
			console.log(`${name} seed ${seed}: ${count} inputs, ${failures.length} failures, ${time}`);

			// The most common minimized inputs, with the options of their first failure and how many minimized to them.
			const groups = [...Map.groupBy(failures, (failure) => failure.input).values()].sort(
				(a, b) => b.length - a.length,
			);

			for (const [failure, ...more] of groups.slice(0, SHOWN_GROUPS)) {
				console.log(`  index ${failure.index} (${more.length + 1}×): ${failure.problem}`);
				console.log(`    input:   ${JSON.stringify(failure.input)}`);
				console.log(`    options: ${JSON.stringify(failure.options)}`);

				if (failure.output !== undefined) {
					console.log(`    output:  ${JSON.stringify(failure.output)}`);
				}
			}

			if (groups.length > SHOWN_GROUPS) {
				console.log(`  ${groups.length - SHOWN_GROUPS} more distinct inputs not shown`);
			}
		}
	}

	console.log(total ? `${total} failures` : 'no failures');
	process.exitCode = total ? 1 : 0;
}

function parseSeeds(value: string): number[] {
	return value.split(',').flatMap((part) => {
		const [from, to = from] = part.split('-').map(Number);

		return Array.from({ length: to - from + 1 }, (_, i) => from + i);
	});
}
