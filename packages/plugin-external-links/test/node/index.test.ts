import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { externalLinks } from '../../src/index.ts';
import type { ExternalLinksOptions } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const html = (markdown: string, options?: ExternalLinksOptions): string =>
	markdownToHtml(markdown, { plugins: [externalLinks(options)] });

test('adds rel="nofollow" to external links by default', () => {
	expect(html('[a](https://example.com) [b](http://example.com) [c](//example.com)')).toBe(
		'<p><a href="https://example.com" rel="nofollow">a</a> <a href="http://example.com" rel="nofollow">b</a> ' +
			'<a href="//example.com" rel="nofollow">c</a></p>\n',
	);
});

test('leaves other links alone', () => {
	expect(html('[a](/docs) [b](#top) [c](./x.md) [d](mailto:a@b.c) [e](https) [f](javascript:x) [g](C:\\x)')).toBe(
		markdownToHtml('[a](/docs) [b](#top) [c](./x.md) [d](mailto:a@b.c) [e](https) [f](javascript:x) [g](C:\\x)'),
	);
});

test('matches protocols in any case', () => {
	expect(html('[a](HTTPS://example.com)')).toBe('<p><a href="HTTPS://example.com" rel="nofollow">a</a></p>\n');
});

test('covers autolinks and GFM autolink literals', () => {
	expect(html('<https://a.com> www.b.com https://c.com')).toBe(
		'<p><a href="https://a.com" rel="nofollow">https://a.com</a> <a href="http://www.b.com" rel="nofollow">www.b.com</a> ' +
			'<a href="https://c.com" rel="nofollow">https://c.com</a></p>\n',
	);
});

test('covers references, including ones before their definition', () => {
	expect(
		html(
			'[a][x] [X] [b][y]\n\n[x]: https://a.com\n[x]: /ignored\n[y]: /local\n\n> [c][z]\n>\n> [z]: https://c.com',
		),
	).toBe(
		'<p><a href="https://a.com" rel="nofollow">a</a> <a href="https://a.com" rel="nofollow">X</a> <a href="/local">b</a></p>\n' +
			'<blockquote>\n<p><a href="https://c.com" rel="nofollow">c</a></p>\n</blockquote>\n',
	);
});

test('sets target and rel from options', () => {
	expect(html('[a](https://a.com)', { target: '_blank', rel: ['noopener', 'noreferrer'] })).toBe(
		'<p><a href="https://a.com" rel="noopener noreferrer" target="_blank">a</a></p>\n',
	);
	expect(html('[a](https://a.com)', { rel: ' noopener  external ' })).toBe(
		'<p><a href="https://a.com" rel="noopener external">a</a></p>\n',
	);
	expect(html('[a](https://a.com)', { rel: [], target: '_blank' })).toBe(
		'<p><a href="https://a.com" target="_blank">a</a></p>\n',
	);
	expect(html('[a](https://a.com)', { rel: '' })).toBe('<p><a href="https://a.com">a</a></p>\n');
});

test('replaces the default protocols', () => {
	expect(html('[a](mailto:a@b.c) [b](https://a.com) <c@d.e>', { protocols: ['mailto'] })).toBe(
		'<p><a href="mailto:a@b.c" rel="nofollow">a</a> <a href="https://a.com">b</a> <a href="mailto:c@d.e" rel="nofollow">c@d.e</a></p>\n',
	);
});

test('works again on the next document', () => {
	const plugins = [externalLinks()];

	expect(markdownToHtml('[a]\n\n[a]: https://a.com', { plugins })).toBe(
		'<p><a href="https://a.com" rel="nofollow">a</a></p>\n',
	);
	expect(markdownToHtml('[a]\n\n[a]: /a', { plugins })).toBe('<p><a href="/a">a</a></p>\n');
});

test.each(['[a]: /a\n\n[a]', '[a]\n\n[a]: /a'])(
	'uses the URL that another plugin gave a definition: %j',
	(markdown) => {
		const move: Plugin = { name: 'move', definition: (node, ctx) => ctx.set(node, 'url', 'HTTPS://a.com') };

		expect(markdownToHtml(markdown, { plugins: [externalLinks(), move] })).toBe(
			'<p><a href="HTTPS://a.com" rel="nofollow">a</a></p>\n',
		);
	},
);

test('works when another plugin renders a nested document with it', () => {
	const links = externalLinks();
	const nested: Plugin = { name: 'nested', code: (node) => void markdownToHtml(node.value, { plugins: [links] }) };

	expect(markdownToHtml('```\nb\n```\n\n[a]\n\n[a]: https://a.com', { plugins: [nested, links] })).toContain(
		'<a href="https://a.com" rel="nofollow">',
	);
});

test('rel is a list in hast', () => {
	expect(markdownToHast('[a](https://a.com)', { plugins: [externalLinks({ target: '_blank' })] })).toMatchObject({
		children: [{ children: [{ properties: { href: 'https://a.com', rel: ['nofollow'], target: '_blank' } }] }],
	});
});

test('lets an earlier plugin remove a reference after the walk', () => {
	const removeFirst: Plugin = {
		name: 'remove-first',
		after(root, ctx) {
			ctx.remove(root.children[0]);
		},
	};

	expect(markdownToHtml('[a]\n\n[b][a]\n\n[a]: https://a.com', { plugins: [removeFirst, externalLinks()] })).toBe(
		'<p><a href="https://a.com" rel="nofollow">b</a></p>\n',
	);
});

test('markdownToMarkdown leaves the attributes out', () => {
	const markdown = '[a](https://a.com) [b]\n\n[b]: https://b.com\n';

	expect(markdownToMarkdown(markdown, { plugins: [externalLinks({ target: '_blank' })] })).toBe(markdown);
});
