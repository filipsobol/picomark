import { expect, test } from 'vitest';
import * as browser from '@picomark/browser';
import picomarkParse from '@picomark/browser/compat';
import * as node from '@picomark/node';
import { decodeEntity as decodeInBrowser } from '../../browser/src/entity.ts';
import { ENTITIES } from '../../node/src/entities.ts';
import { decodeEntity as decodeInNode } from '../../node/src/entity.ts';
import footnotes from '../fixtures/footnotes.json' with { type: 'json' };
import gfm from '../fixtures/gfm-spec.json' with { type: 'json' };
import spec from '../fixtures/spec.json' with { type: 'json' };
import { fuzzers, rng } from '../fuzz/fuzz.ts';

// First, as the element it decodes with is made once.
test('@picomark/browser decodes in a page with an element named createElement', () => {
	document.body.insertAdjacentHTML('beforeend', '<img name=createElement>');

	try {
		expect(browser.markdownToHtml('&copy;')).toBe('<p>©</p>\n');
	} finally {
		document.querySelector('img')!.remove();
	}
});

// @picomark/browser decodes named character references with the browser's HTML parser and @picomark/node with its own table;
// the rest is the same code, so their output must be the same.
const examples = Object.entries({ 'spec.json': spec, 'gfm-spec.json': gfm, 'footnotes.json': footnotes }).flatMap(
	([file, list]) => list.map(({ markdown }, i) => ({ name: `${file} ${i}`, markdown })),
);

test.each(examples)('@picomark/browser converts $name as @picomark/node does', ({ markdown }) => {
	expect(browser.markdownToHtml(markdown)).toBe(node.markdownToHtml(markdown));
	expect(browser.markdownToMdast(markdown)).toStrictEqual(node.markdownToMdast(markdown));
	expect(browser.markdownToMarkdown(markdown)).toBe(node.markdownToMarkdown(markdown));
});

// Inputs and style options from the `markdown` fuzzer, with a fixed seed.
const GENERATED = 2000;

test('@picomark/browser converts generated Markdown as @picomark/node does', () => {
	const random = rng(1);

	for (let i = 0; i < GENERATED; i++) {
		const { parts, options } = fuzzers.markdown.generate(random);
		const markdown = parts.join('');
		const message = `input ${i}: ${JSON.stringify(markdown)}`;

		expect(browser.markdownToHtml(markdown, options), message).toBe(node.markdownToHtml(markdown, options));
		expect(browser.markdownToMdast(markdown, options), message).toStrictEqual(
			node.markdownToMdast(markdown, options),
		);
		expect(browser.markdownToMarkdown(markdown, options), message).toBe(node.markdownToMarkdown(markdown, options));
	}
});

// Names the HTML parser could decode differently: without their semicolon, a known name followed by more characters,
// other cases of known names, the longest name and names that decode to two code points. Objects have `constructor`.
const NAMES = ['amp', 'AMP', 'Amp', 'ampx', 'not', 'notit', 'notin', 'copysr', 'semi', 'nbsp', 'lt', 'LTx', 'a1', '1'];

NAMES.push('CounterClockwiseContourIntegral', 'NotNestedGreaterGreater', 'fjlig', 'ThickSpace', 'constructor');

test.each(NAMES)('&%s; decodes in the browser as in Node.js', (name) => {
	const text = `&${name};`;

	expect(decodeInBrowser(text, 1, text.length - 1)).toBe(decodeInNode(text, 1, text.length - 1));
});

test('the table of entities has the names and values of the browser', () => {
	const entities = ENTITIES.flatMap((names, index) => {
		const list = names ? names.split(' ') : [];
		const letter = String.fromCharCode('A'.charCodeAt(0) + index);

		return list.flatMap((name, i) => (i % 2 ? [] : [[letter + name, list[i + 1]]]));
	});

	expect(entities).toHaveLength(2125);

	for (const [name, value] of entities) {
		expect(decodeInBrowser(name, 0, name.length), name).toBe(value);
	}
});

test('@picomark/browser/compat sets the parser of a unified processor', () => {
	const processor: { parser?: (document: string) => unknown } = {};

	picomarkParse.call(processor, { gfm: false });

	expect(processor.parser!('# ~~a~~ &copy;')).toStrictEqual(
		browser.markdownToMdast('# ~~a~~ &copy;', { gfm: false }),
	);
});
