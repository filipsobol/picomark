// Output equivalence: each contender's HTML against unified's on every corpus file and the Markdown fixtures, compared
// as parse5 trees after normalization. Prints one JSON line per contender, with each class of difference.
// `node measure/equivalence.mjs`
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseFragment } from 'parse5';
import { markdown as contenders } from '../lib/contenders.mjs';
import { corpora, corpusPaths } from '../lib/corpus.mjs';
import { readFixture } from '../lib/fixtures.mjs';

const REFERENCE = 'unified';
// `large` only repeats `medium`.
const FIXTURES = ['small', 'medium', 'gfm', 'chat'];
const PREFORMATTED = new Set(['pre', 'textarea']);
// Above this many cells in the alignment table, children aren't aligned and are paired by position instead.
const MAX_ALIGNMENT_CELLS = 25e6;
const SEPARATOR = '\u0000';

// Attributes in name order. Class tokens are sorted, `style="text-align: x"` counts as `align="x"`, and
// `disabled="disabled"` as `disabled=""`.
function normalizeAttributes(attrs) {
	const result = {};

	for (const { name, value } of attrs) {
		const alignment = name === 'style' && value.match(/^\s*text-align:\s*(\w+);?\s*$/);

		if (alignment) {
			result.align = alignment[1];
		} else if (name === 'class') {
			result[name] = value.split(/\s+/).filter(Boolean).sort().join(' ');
		} else {
			result[name] = value === name ? '' : value;
		}
	}

	return Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Elements become `{ tag, attrs, children, key }`, text `{ text, key }`, comments `{ comment, key }`. Outside `pre`,
// whitespace collapses and is trimmed, and whitespace-only text is dropped. `key` is equal for equal subtrees.
function normalize(nodes, preformatted) {
	const result = [];

	for (const node of nodes) {
		if (node.nodeName === '#text') {
			const text = preformatted ? node.value : node.value.replace(/\s+/g, ' ').trim();

			if (text) {
				result.push({ text, key: `#${text}` });
			}
		} else if (node.nodeName === '#comment') {
			result.push({ comment: node.data, key: `!${node.data}` });
		} else if (node.tagName) {
			const tag = node.tagName;
			const attrs = normalizeAttributes(node.attrs);
			const children = normalize((node.content ?? node).childNodes, preformatted || PREFORMATTED.has(tag));
			const key = `<${tag} ${JSON.stringify(attrs)}>${children.map((child) => child.key).join(SEPARATOR)}</>`;

			result.push({ tag, attrs, children, key });
		}
	}

	return result;
}

const label = (node) => {
	if (node.tag) {
		return `<${node.tag}>`;
	}

	return node.text === undefined ? 'comment' : 'text';
};

const signature = (node) => node.tag ?? (node.text === undefined ? '!' : '#');

// Pairs of indexes of the longest common subsequence of node signatures.
function align(a, b) {
	if (a.length * b.length > MAX_ALIGNMENT_CELLS) {
		return [];
	}

	const width = b.length + 1;
	const lengths = new Uint32Array((a.length + 1) * width);

	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i * width + j] =
				signature(a[i]) === signature(b[j])
					? lengths[(i + 1) * width + j + 1] + 1
					: Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
		}
	}

	const pairs = [];

	for (let i = 0, j = 0; i < a.length && j < b.length;) {
		if (signature(a[i]) === signature(b[j])) {
			pairs.push([i++, j++]);
		} else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
			i++;
		} else {
			j++;
		}
	}

	return pairs;
}

// Children the reference has (`missing`) and the contender has instead (`extra`), between two aligned pairs.
function classifyGap(missing, extra, parent, report) {
	if (!missing.length && !extra.length) {
		return;
	}

	const keys = (nodes) => nodes.map((node) => node.key).join(SEPARATOR);

	if (missing.length === 1 && extra.length && missing[0].tag && keys(missing[0].children) === keys(extra)) {
		return report(`${label(missing[0])} wrapper missing in <${parent}>`);
	}

	if (extra.length === 1 && missing.length && extra[0].tag && keys(extra[0].children) === keys(missing)) {
		return report(`extra ${label(extra[0])} wrapper in <${parent}>`);
	}

	const paired = Math.min(missing.length, extra.length);

	for (let i = 0; i < paired; i++) {
		report(`${label(extra[i])} instead of ${label(missing[i])} in <${parent}>`);
	}

	for (const node of missing.slice(paired)) {
		report(`${label(node)} missing in <${parent}>`);
	}

	for (const node of extra.slice(paired)) {
		report(`extra ${label(node)} in <${parent}>`);
	}
}

function compareChildren(a, b, parent, report) {
	let start = 0;

	while (start < a.length && start < b.length && a[start].key === b[start].key) {
		start++;
	}

	let endA = a.length;
	let endB = b.length;

	while (endA > start && endB > start && a[endA - 1].key === b[endB - 1].key) {
		endA--;
		endB--;
	}

	const restA = a.slice(start, endA);
	const restB = b.slice(start, endB);
	let i = 0;
	let j = 0;

	for (const [pairA, pairB] of [...align(restA, restB), [restA.length, restB.length]]) {
		classifyGap(restA.slice(i, pairA), restB.slice(j, pairB), parent, report);

		if (pairA < restA.length) {
			compareNodes(restA[pairA], restB[pairB], parent, report);
		}

		i = pairA + 1;
		j = pairB + 1;
	}
}

function compareNodes(a, b, parent, report) {
	if (a.key === b.key) {
		return;
	}

	if (!a.tag) {
		return report(`${label(a)} differs in <${parent}>`);
	}

	const attributes = [...new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])].sort().flatMap((name) => {
		if (!(name in b.attrs)) {
			return [`no ${name}`];
		}

		if (!(name in a.attrs)) {
			return [`extra ${name}`];
		}

		return a.attrs[name] === b.attrs[name] ? [] : [`other ${name}`];
	});

	// One class per element type; the attribute differences seen on it are listed with the class.
	if (attributes.length) {
		report(`attributes differ on <${a.tag}>`, attributes);
	}

	compareChildren(a.children, b.children, a.tag, report);
}

const tree = (html) => normalize(parseFragment(html).childNodes, false);

const inputs = [
	...corpora.flatMap((corpus) =>
		corpusPaths(corpus).map((path) => ({
			name: `${corpus}/${basename(path)}`,
			source: readFileSync(path, 'utf8'),
		})),
	),
	...(await Promise.all(FIXTURES.map(async (name) => ({ name, source: await readFixture(name) })))),
];

const renderReference = await contenders[REFERENCE]();
const referenceTrees = (await Promise.all(inputs.map(({ source }) => renderReference(source)))).map(tree);

for (const [contender, load] of Object.entries(contenders)) {
	if (contender === REFERENCE) {
		continue;
	}

	const render = await load();
	const classes = new Map();
	let equivalent = 0;

	for (const [index, { name, source }] of inputs.entries()) {
		const html = await render(source);

		let differs = false;

		const report = (difference, details = []) => {
			differs = true;

			const entry = classes.get(difference) ?? { count: 0, files: new Set(), details: new Set() };

			entry.count++;
			entry.files.add(name);

			for (const detail of details) {
				entry.details.add(detail);
			}

			classes.set(difference, entry);
		};

		compareChildren(referenceTrees[index], tree(html), 'root', report);

		if (!differs) {
			equivalent++;
		}
	}

	console.log(
		JSON.stringify({
			reference: REFERENCE,
			contender,
			files: inputs.length,
			equivalent,
			classes: [...classes]
				.map(([name, { count, files, details }]) => ({
					name: details.size ? `${name}: ${[...details].sort().join(', ')}` : name,
					count,
					files: files.size,
					example: [...files][0],
				}))
				.sort((a, b) => b.files - a.files || b.count - a.count),
		}),
	);
}
