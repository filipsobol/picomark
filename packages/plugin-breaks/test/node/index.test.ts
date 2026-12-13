import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/node';
import { breaks } from '../../src/index.ts';

const html = (markdown: string): string => markdownToHtml(markdown, { plugins: [breaks()] });

test('turns line endings in paragraphs into breaks and drops the whitespace around them', () => {
	expect(html('a \n  b\r\nc\rd')).toBe('<p>a<br />\nb<br />\nc<br />\nd</p>\n');
});

test('covers headings, inline content and containers', () => {
	expect(html('Foo\nbar\n===\n\n> *a\n> b* [c\nd](u)\n\n- e\n  f')).toBe(
		'<h1>Foo<br />\nbar</h1>\n<blockquote>\n<p><em>a<br />\nb</em> <a href="u">c<br />\nd</a></p>\n</blockquote>\n<ul>\n<li>e<br />\nf</li>\n</ul>\n',
	);
});

test('adds no empty text next to a line ending at the edge of a text node', () => {
	expect(markdownToMdast('*a*\nb\n*c*', { plugins: [breaks()], position: false }).children).toEqual([
		{
			type: 'paragraph',
			children: [
				{ type: 'emphasis', children: [{ type: 'text', value: 'a' }] },
				{ type: 'break' },
				{ type: 'text', value: 'b' },
				{ type: 'break' },
				{ type: 'emphasis', children: [{ type: 'text', value: 'c' }] },
			],
		},
	]);
});

test('leaves code, inline code, raw HTML, image alt text and hard breaks alone', () => {
	const markdown = '```\na\nb\n```\n\n<div>\na\nb\n</div>\n\n`a\nb` <span\nid="x"> ![a\nb](u) c\\\nd  \ne';

	expect(html(markdown)).toBe(markdownToHtml(markdown));
});

test('writes breaks as backslashes in Markdown and as <br> in hast', () => {
	expect(markdownToMarkdown('a\nb', { plugins: [breaks()] })).toBe('a\\\nb\n');
	expect(markdownToHast('a\nb', { plugins: [breaks()] }).children[0]).toMatchObject({
		children: [
			{ type: 'text', value: 'a' },
			{ type: 'element', tagName: 'br' },
			{ type: 'text', value: '\n' },
			{ type: 'text', value: 'b' },
		],
	});
});

// More lines than the pass limit, so all line endings must be replaced in one pass.
test('replaces all line endings of a text node at once', () => {
	expect(html('a\n'.repeat(1000)).split('<br />').length).toBe(1000);
});
