// Cold start in a fresh process: import a Markdown → HTML contender, then render one document.
// `node measure/cold.mjs <contender> <file>`
import { readFileSync } from 'node:fs';
import { markdown } from '../lib/contenders.mjs';

const [contender, file] = process.argv.slice(2);
const source = readFileSync(file, 'utf8');

const importStart = performance.now();
const render = await markdown[contender]();
const firstStart = performance.now();
const outputBytes = Buffer.byteLength(await render(source));
const firstMs = performance.now() - firstStart;

if (!outputBytes) {
	throw new Error(`${contender} produced no output`);
}

console.log(
	JSON.stringify({
		bootMs: performance.nodeTiming.bootstrapComplete,
		importMs: firstStart - importStart,
		firstMs,
	}),
);
