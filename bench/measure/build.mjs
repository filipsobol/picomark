// One static build in a fresh process: import a Markdown → HTML contender, render every file once in the given order,
// then keep rendering for the steady state.
// `node --expose-gc measure/build.mjs <contender> <warmup ms> <steady ms> <file…>`
import { readFileSync } from 'node:fs';
import v8 from 'node:v8';
import { markdown } from '../lib/contenders.mjs';
import { statusKiB } from '../lib/status.mjs';

const [contender, warmupMs, steadyMs, ...paths] = process.argv.slice(2);
const docs = paths.map((path) => readFileSync(path, 'utf8'));
const sizes = docs.map((doc) => Buffer.byteLength(doc));
const rssBeforeKiB = statusKiB('VmRSS');

// Every call is awaited, for Comark's async API: for picomark, that measured within noise of plain calls.
const importStart = performance.now();
const render = await markdown[contender]();
const importMs = performance.now() - importStart;
let outputBytes = 0;
const buildStart = performance.now();

for (const doc of docs) {
	outputBytes += Buffer.byteLength(await render(doc));
}

const buildMs = performance.now() - buildStart;
const peakKiB = statusKiB('VmHWM');

globalThis.gc();
globalThis.gc();

const retainedKiB = statusKiB('VmRSS') - rssBeforeKiB;

let i = 0;

for (const warmupStart = performance.now(); performance.now() - warmupStart < Number(warmupMs); i++) {
	outputBytes += Buffer.byteLength(await render(docs[i % docs.length]));
}

const allocatedBefore = v8.getHeapStatistics().total_allocated_bytes;
let steadyBytes = 0;
const steadyStart = performance.now();

for (; performance.now() - steadyStart < Number(steadyMs); i++) {
	outputBytes += Buffer.byteLength(await render(docs[i % docs.length]));
	steadyBytes += sizes[i % docs.length];
}

const steadyElapsedMs = performance.now() - steadyStart;
const allocatedBytes = v8.getHeapStatistics().total_allocated_bytes - allocatedBefore;

if (!outputBytes) {
	throw new Error(`${contender} produced no output`);
}

console.log(
	JSON.stringify({
		bytes: sizes.reduce((sum, size) => sum + size, 0),
		importMs,
		buildMs,
		peakKiB,
		retainedKiB,
		steadyMs: steadyElapsedMs,
		steadyBytes,
		allocatedBytes,
	}),
);
