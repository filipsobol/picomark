import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { math } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const syntax = [math()];

test('makes hast that rehype-katex can find', () => {
	expect(markdownToHast('$a$\n\n$$\nb\n$$', { syntax }).children).toMatchObject([
		{ children: [{ tagName: 'code', properties: { className: ['language-math', 'math-inline'] } }] },
		{},
		{
			tagName: 'pre',
			children: [
				{
					tagName: 'code',
					properties: { className: ['language-math', 'math-display'] },
					children: [{ type: 'text', value: 'b' }],
				},
			],
		},
	]);
});

test('plugins visit, change and insert math', () => {
	const plugin: Plugin = {
		name: 'change',
		math(node, ctx) {
			if (node.value !== 'b') {
				return;
			}

			ctx.insertAfter(node, { type: 'math', value: 'c' });
			ctx.setAttribute(node, 'id', node.meta);
			ctx.set(node, 'value', '<$$>');
		},
		inlineMath(node, ctx) {
			if (node.value !== 'a') {
				return;
			}

			ctx.replace(node, [
				{ type: 'inlineMath', value: 'x' },
				{ type: 'inlineMath', value: 'y$', data: { hName: 'span' } },
			]);
		},
	};
	const markdown = '$a$\n\n$$ m\nb\n$$';

	expect(markdownToHtml(markdown, { syntax, plugins: [plugin] })).toBe(
		'<p><code class="language-math math-inline">x</code><span class="language-math math-inline">y$</span></p>\n' +
			'<pre id="m"><code class="language-math math-display">&lt;$$&gt;</code></pre>\n' +
			'<pre><code class="language-math math-display">c</code></pre>\n',
	);
	expect(markdownToMarkdown(markdown, { syntax, plugins: [plugin] })).toBe(
		'$x$<!---->$$ y$ $$\n\n$$$m\n<$$>\n$$$\n\n$$\nc\n$$\n',
	);
});

test.each([
	['x', '<p><code class="x">a</code></p>\n'],
	[null, '<p><code>a</code></p>\n'],
])('a plugin can replace or remove the built-in class: %s', (value, expected) => {
	const plugin: Plugin = { name: 'class', inlineMath: (node, ctx) => ctx.setAttribute(node, 'class', value) };

	expect(markdownToHtml('$a$', { syntax, plugins: [plugin] })).toBe(expected);
});

test('escapes text that would become math', () => {
	expect(markdownToMarkdown('\\$5 and \\$6\n\n\\$$', { syntax })).toBe('\\$5 and \\$6\n\n\\$\\$\n');
	expect(htmlToMarkdown('<p>$5 and $6</p>', { syntax })).toBe('\\$5 and \\$6\n');
	expect(htmlToMarkdown('<p>$5 and $6</p>')).toBe('$5 and $6\n');
});

// Plugins that replace math `E` with `content`.
const replaceWith = (...content: object[]): Plugin => ({
	name: 'replace',
	inlineMath(view, ctx) {
		if (view.value === 'E') {
			ctx.replace(view, content as never);
		}
	},
});

test.each([
	['a \\<$E$img src=x onerror=alert(1)>', 'a \\<img src=x onerror=alert(1)>\n'],
	['\\<$E$javascript:alert(1)>', '\\<javascript:alert(1)>\n'],
	['!$E$[a](b)', '\\![a](b)\n'],
	['a *$E$* b', 'a  b\n'],
	['$E$', ''],
])('empty math in %j leaves the text around it escaped', (markdown, expected) => {
	const plugins = [replaceWith({ type: 'inlineMath', value: '' })];

	expect(markdownToMarkdown(markdown, { syntax, plugins })).toBe(expected);
});

test('keeps neighboring math apart, also blocks in phrasing', () => {
	const block = { type: 'math', value: '<img src=x onerror=alert(1)>' };
	const inlineNode = { type: 'inlineMath', value: 'y' };
	const write = (...content: object[]): string =>
		markdownToMarkdown('a $E$ b', { syntax, plugins: [replaceWith(...content)] });

	expect(write(block, inlineNode)).toBe('a $<img src=x onerror=alert(1)>$<!---->$y$ b\n');
	expect(write(inlineNode, block)).toBe('a $y$<!---->$<img src=x onerror=alert(1)>$ b\n');
	expect(write(inlineNode, { type: 'inlineMath', value: '' }, inlineNode)).toBe('a $y$<!---->$y$ b\n');
});

test.each([
	['a function, such as a unified plugin or `math`', math],
	['a document plugin', { name: 'a', text() {} }],
	['an empty object', {}],
	['an array', [math()]],
	['a package name', '@picomark/plugin-directives'],
	['null', null],
])('the `syntax` option rejects %s', (_, plugin) => {
	const options = { syntax: [plugin as never] };
	const message = /`syntax` takes only picomark syntax plugins/;

	expect(() => markdownToHtml('a', options)).toThrow(message);
	expect(() => liteToHtml('a', options)).toThrow(message);
	expect(() => htmlToMarkdown('<p>a</p>', options)).toThrow(message);
});
