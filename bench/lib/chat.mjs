// Chat messages to stream: the `chat` fixture, then sections cut from the corpus at headings, as stand-ins for chat
// answers. remark-parse finds the headings, so `#` lines in code blocks don't count.
import { readFileSync } from 'node:fs';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { corpora, corpusPaths } from './corpus.mjs';
import { readFixture } from './fixtures.mjs';

// Chat answers are about 0.5–8 kB (a guess); sections outside that range are skipped.
const MIN_BYTES = 500;
const MAX_BYTES = 8000;
// 10 from each corpus, 20 warm messages in total.
const SECTIONS_PER_CORPUS = 10;
// Sections start at `##` and `###` headings, so long API pages split into one section per method.
const MAX_DEPTH = 3;

function sections(source) {
	const starts = unified()
		.use(remarkParse)
		.parse(source)
		.children.filter((node) => node.type === 'heading' && node.depth <= MAX_DEPTH)
		.map((node) => node.position.start.offset);

	return starts.map((start, i) => source.slice(start, starts[i + 1]));
}

/** The messages, the same in every run: the chat fixture, then evenly spaced sections from each corpus. */
export async function chatMessages() {
	const cut = corpora.flatMap((corpus) => {
		const candidates = corpusPaths(corpus)
			.flatMap((path) => sections(readFileSync(path, 'utf8')))
			.filter((section) => {
				const bytes = Buffer.byteLength(section);

				return bytes >= MIN_BYTES && bytes <= MAX_BYTES;
			});

		return Array.from(
			{ length: SECTIONS_PER_CORPUS },
			(_, i) => candidates[Math.floor((i * candidates.length) / SECTIONS_PER_CORPUS)],
		);
	});

	return [await readFixture('chat'), ...cut];
}
