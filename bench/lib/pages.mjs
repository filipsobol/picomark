// Real web pages for HTML → Markdown, pinned to one version each: Wikipedia by revision, the others as Internet
// Archive snapshots in their original bytes (`id_`). They're downloaded on demand into a git-ignored cache and never
// committed. `node bench/lib/pages.mjs` downloads the missing ones.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CACHE = new URL('../../scratch/pages-cache/', import.meta.url);
const ARCHIVE = 'https://web.archive.org/web/';

export const pages = [
	{ name: 'wikipedia', url: 'https://en.wikipedia.org/w/index.php?title=Markdown&oldid=1388502050' },
	{
		name: 'mdn',
		url: `${ARCHIVE}20261114160015id_/https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map`,
	},
	{ name: 'github', url: `${ARCHIVE}20261029051603id_/https://github.com/remarkjs/remark` },
	{ name: 'nodedocs', url: `${ARCHIVE}20261117124159id_/https://nodejs.org/api/fs.html` },
	{ name: 'hn', url: `${ARCHIVE}20261128141733id_/https://news.ycombinator.com/` },
	{ name: 'bbc', url: `${ARCHIVE}20261128003430id_/https://www.bbc.com/news` },
	{ name: 'python', url: `${ARCHIVE}20261125214626id_/https://docs.python.org/3/library/re.html` },
	{ name: 'spec-tables', url: `${ARCHIVE}20261118020847id_/https://html.spec.whatwg.org/multipage/tables.html` },
];

export const isCached = (name) => existsSync(new URL(`${name}.html`, CACHE));

/** The HTML of a cached page, or `undefined` if it hasn't been downloaded. */
export function cachedPage(name) {
	try {
		return readFileSync(new URL(`${name}.html`, CACHE), 'utf8');
	} catch {
		return undefined;
	}
}

/** The HTML of a page, downloaded first if it isn't cached. */
export async function readPage(name) {
	const page = pages.find((p) => p.name === name);

	if (!page) {
		throw new Error(`Unknown page ${name}`);
	}

	const cached = cachedPage(name);

	if (cached !== undefined) {
		return cached;
	}

	const response = await fetch(page.url, { headers: { 'user-agent': 'picomark-bench page fetcher' } });

	if (!response.ok) {
		throw new Error(`${page.url}: HTTP ${response.status}`);
	}

	const html = await response.text();

	mkdirSync(CACHE, { recursive: true });
	writeFileSync(new URL(`${name}.html`, CACHE), html);

	return html;
}

if (import.meta.main) {
	for (const { name } of pages) {
		console.log(name, (await readPage(name)).length);
	}
}
