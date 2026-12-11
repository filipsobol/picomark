import { readFileSync } from 'node:fs';
import { cachedPage, isCached, pages } from './pages.mjs';

const LARGE_COPIES = 50;
// Timed documents per page. Slower contenders time fewer: each timed batch is capped at `BUDGET_MS` in run.mjs.
const PAGE_ITERATIONS = {
	wikipedia: 30,
	mdn: 60,
	github: 30,
	nodedocs: 12,
	hn: 300,
	bbc: 60,
	python: 30,
	'spec-tables': 12,
};

// Web pages for HTML → Markdown, listed only when they're cached.
export const pageNames = Object.keys(PAGE_ITERATIONS).filter(isCached);

export const fixtures = [
	{ name: 'small', iterations: 30000 },
	{ name: 'medium', iterations: 380 },
	{ name: 'gfm', iterations: 250 },
	{ name: 'large', iterations: 48 },
	{ name: 'chat', iterations: 1900 },
	...Object.entries(PAGE_ITERATIONS).map(([name, iterations]) => ({ name, iterations })),
];

function readMarkdown(name) {
	const file = name === 'large' ? 'medium' : name;
	const source = readFileSync(new URL(`../fixtures/${file}.md`, import.meta.url), 'utf8');

	return name === 'large' ? Array(LARGE_COPIES).fill(source).join('\n\n---\n\n') : source;
}

export async function readFixture(name) {
	if (pages.some((page) => page.name === name)) {
		const html = cachedPage(name);

		if (html === undefined) {
			throw new Error(`Page ${name} isn't cached. Run \`node bench/lib/pages.mjs\`.`);
		}

		return html;
	}

	return readMarkdown(name);
}
