import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseFragment } from 'parse5';
import { markdown, streaming, suites, takeCounted } from './lib/contenders.mjs';
import { readFixture } from './lib/fixtures.mjs';

// Contenders whose output must equal the first one's in the same suite.
const IDENTICAL = {
	'markdown-output': [['unified', 'picomark']],
	'html-markdown': [['unified', 'picomark']],
};
// Fixtures where those contenders still differ, and must keep differing. `medium` (so also `large`) has a code span that
// continues on the next line, which picomark writes on one line. On the web pages, blocks inside a paragraph or table cell
// give way to their content, empty paragraphs, lists and links are left out, and lists are tighter. `github` has a table
// with cells that span rows or columns, where picomark places and aligns cells like browsers do.
const DIFFERENT = {
	'markdown-output': ['medium', 'large'],
	'html-markdown': ['wikipedia', 'mdn', 'github', 'nodedocs', 'hn', 'bbc', 'python', 'spec-tables'],
};

const loadAll = async (contenders) =>
	new Map(await Promise.all(Object.entries(contenders).map(async ([name, load]) => [name, await load()])));
const markdownRenders = await loadAll(markdown);
const loaded = Object.fromEntries(
	await Promise.all(
		Object.entries(suites).map(async ([suite, { contenders }]) => [suite, await loadAll(contenders)]),
	),
);

// Output comparisons are collected and reported at the end, so one failing input doesn't hide the others.
const failures = [];

function collect(check) {
	try {
		check();
	} catch (error) {
		failures.push(error.message.split('\n')[0]);
	}
}

for (const [suite, { fixtures, skip = {} }] of Object.entries(suites)) {
	for (const fixture of fixtures) {
		const source = await readFixture(fixture);
		const outputs = new Map();
		const counts = new Map();

		for (const [name, render] of loaded[suite]) {
			if (skip[name]?.[fixture]) {
				console.log(`${suite}/${fixture}/${name}: skipped: ${skip[name][fixture]}`);
				continue;
			}

			const output = await render(source);
			const label = `${suite}/${fixture}/${name}`;

			outputs.set(name, output);
			assert.ok(typeof output === 'string' && output.trim(), `${label}: empty or non-string output`);
			assert.equal(await render(source), output, `${label}: repeated render changed output`);
			console.log(
				`${label}: ${Buffer.byteLength(output)} bytes, sha256 ${createHash('sha256').update(output).digest('hex')}`,
			);

			if (suite === 'plugins-heavy') {
				counts.set(name, takeCounted());
			}

			// `small` has no level-1 heading, so this only checks the other fixtures.
			if (suite === 'plugins-light' && fixture !== 'small') {
				assert.ok(!output.includes('<h1'), `${label}: heading depth unchanged`);
			}
		}

		if (counts.size) {
			collect(() => {
				assert.equal(new Set(counts.values()).size, 1, `${suite}/${fixture}: counts differ: ${[...counts]}`);
				assert.ok(counts.get('picomark') > 0, `${suite}/${fixture}: no nodes counted`);
			});
		}

		if (outputs.has('picomark-lite')) {
			collect(() =>
				assert.equal(
					outputs.get('picomark-lite'),
					outputs.get('picomark'),
					`${suite}/${fixture}: picomark-lite ≠ picomark`,
				),
			);
		}

		for (const [reference, ...others] of IDENTICAL[suite] ?? []) {
			for (const name of others) {
				if (DIFFERENT[suite]?.includes(fixture)) {
					collect(() =>
						assert.notDeepEqual(
							outputs.get(name),
							outputs.get(reference),
							`${suite}/${fixture}: ${name} = ${reference}`,
						),
					);
					continue;
				}

				collect(() =>
					assert.deepEqual(
						outputs.get(name),
						outputs.get(reference),
						`${suite}/${fixture}: ${name} ≠ ${reference}`,
					),
				);
			}
		}
	}
}

function* descendants(node) {
	for (const child of node.childNodes ?? []) {
		yield child;
		yield* descendants(child);
	}
}

// Every Markdown → HTML contender renders the `gfm` fixture's task lists and footnotes, picomark-lite gives picomark's
// HTML byte for byte, and picomark-compat gives unified's.
const gfm = await readFixture('gfm');
const gfmOutputs = new Map();

for (const [name, render] of markdownRenders) {
	gfmOutputs.set(name, await render(gfm));

	const nodes = [...descendants(parseFragment(gfmOutputs.get(name)))];
	const checkboxes = nodes.filter(
		(node) =>
			node.tagName === 'input' && node.attrs.some((attr) => attr.name === 'type' && attr.value === 'checkbox'),
	);

	collect(() => {
		assert.equal(checkboxes.length, 48, `${name}: task checkboxes on gfm`);
		assert.equal(
			checkboxes.filter((node) => node.attrs.some((attr) => attr.name === 'checked')).length,
			24,
			`${name}: checked tasks on gfm`,
		);
		assert.equal(nodes.filter((node) => node.tagName === 'sup').length, 24, `${name}: footnote references on gfm`);
	});
}

collect(() =>
	assert.equal(gfmOutputs.get('picomark-lite'), gfmOutputs.get('picomark'), 'gfm: picomark-lite ≠ picomark'),
);
collect(() =>
	assert.equal(gfmOutputs.get('picomark-compat'), gfmOutputs.get('unified'), 'gfm: picomark-compat ≠ unified'),
);

const chat = await readFixture('chat');
const streamed = (await streaming.comark())();

for (let end = 7; end < chat.length; end += 11) {
	await streamed(chat.slice(0, end));
}

const [last, oneShot] = [await streamed(chat), await markdownRenders.get('comark')(chat)];

collect(() => assert.equal(last, oneShot, 'streaming Comark ≠ one-shot Comark'));

if (failures.length) {
	console.error(`${failures.length} failed:\n${failures.join('\n')}`);
	process.exitCode = 1;
}
