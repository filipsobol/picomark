// Chat streaming in a fresh process: render each message after every chunk, the first message cold, the rest warm.
// stdin: a JSON array of `{ text, ends }`, where `ends` are the chunk boundaries. `node measure/stream.mjs <contender>`
import { json } from 'node:stream/consumers';
import { streaming } from '../lib/contenders.mjs';

const P99 = 0.99;

const [contender] = process.argv.slice(2);
const messages = await json(process.stdin);
const start = await streaming[contender]();

let outputBytes = 0;

async function stream({ text, ends }, latencies) {
	const render = start();

	for (const end of ends) {
		const updateStart = performance.now();

		outputBytes += Buffer.byteLength(await render(text.slice(0, end)));
		latencies.push(performance.now() - updateStart);
	}
}

const firstStart = performance.now();

await stream(messages[0], []);

const firstMs = performance.now() - firstStart;

const latencies = [];
const warmStart = performance.now();

for (const message of messages.slice(1)) {
	await stream(message, latencies);
}

const warmMs = performance.now() - warmStart;

if (!outputBytes) {
	throw new Error(`${contender} produced no output`);
}

latencies.sort((a, b) => a - b);
console.log(
	JSON.stringify({
		firstMs,
		warmMs,
		warmMessages: messages.length - 1,
		updates: latencies.length,
		p99Ms: latencies[Math.floor(latencies.length * P99)],
	}),
);
