import { text } from 'node:stream/consumers';
import { suites } from '../lib/contenders.mjs';
import { statusKiB } from '../lib/status.mjs';

// Slow contenders still warm up and time this many documents when the time budget would allow fewer.
const MIN_WARMUP = 2;
const MIN_TIMED = 3;

const [suite, name, iterations, budget] = process.argv.slice(2);
const render = await suites[suite].contenders[name]();
const source = await text(process.stdin);
const maxCount = Number(iterations);
// Without a budget, as in direct runs, the fixture's count applies.
const budgetMs = budget === undefined ? Infinity : Number(budget);
const peakBefore = statusKiB('VmHWM');

const start = performance.now();
let result = render(source);
const asyncRender = result instanceof Promise;

if (asyncRender) {
	result = await result;
}

const firstBytes = Buffer.byteLength(result);
const firstMs = performance.now() - start;

// Warm up for half the fixture's count, or for the time budget: a 250 ms warmup measured unified about 6% slower.
const warmupLimit = Math.ceil(maxCount / 2);
const warmupStart = performance.now();
let warmup = 0;
const warming = () => warmup < warmupLimit && (warmup < MIN_WARMUP || performance.now() - warmupStart < budgetMs);
let bytes = 0;

if (asyncRender) {
	for (; warming(); warmup++) {
		result = await render(source);
		bytes += Buffer.byteLength(result);
	}
} else {
	for (; warming(); warmup++) {
		result = render(source);
		bytes += Buffer.byteLength(result);
	}
}

// The timed batch fits the budget at the warmup's rate, between MIN_TIMED and the fixture's count.
const count = Math.min(
	maxCount,
	Math.max(MIN_TIMED, Math.ceil((budgetMs * warmup) / (performance.now() - warmupStart))),
);

const warmStart = performance.now();

if (asyncRender) {
	for (let i = 0; i < count; i++) {
		result = await render(source);
		bytes += Buffer.byteLength(result);
	}
} else {
	for (let i = 0; i < count; i++) {
		result = render(source);
		bytes += Buffer.byteLength(result);
	}
}

const warmMs = performance.now() - warmStart;
const peakKiB = statusKiB('VmHWM');

if (!firstBytes || bytes !== firstBytes * (warmup + count)) {
	throw new Error(`${name} produced empty or inconsistent output`);
}

console.log(
	JSON.stringify({
		count,
		firstMs,
		warmMs,
		baselineKiB: peakBefore,
		peakKiB,
	}),
);
