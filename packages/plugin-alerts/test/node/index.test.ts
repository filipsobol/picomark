import { expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMdast } from '@picomark/node';
import { alerts } from '../../src/index.ts';
import type { Plugin } from '@picomark/node';

const html = (markdown: string): string => markdownToHtml(markdown, { plugins: [alerts()] });
// The icons make expected HTML hard to read, so tests that aren't about them leave them out.
const withoutIcons = (markdown: string): string => html(markdown).replace(/<svg .*?<\/svg>/g, '<svg />');

test('renders an alert like GitHub', () => {
	expect(html('> [!NOTE]\n> Body *text*.')).toBe(
		'<div class="markdown-alert markdown-alert-note">\n' +
			'<p class="markdown-alert-title"><svg class="octicon octicon-info mr-2" viewBox="0 0 16 16" version="1.1" width="16" height="16" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"></path></svg>Note</p>\n' +
			'<p>Body <em>text</em>.</p>\n' +
			'</div>\n',
	);
});

test.each([
	['TIP', 'tip', 'light-bulb', 'Tip'],
	['IMPORTANT', 'important', 'report', 'Important'],
	['WARNING', 'warning', 'alert', 'Warning'],
	['CAUTION', 'caution', 'stop', 'Caution'],
])('renders [!%s] with its class, icon and title', (marker, type, icon, title) => {
	const result = html(`> [!${marker}]\n> a`);

	expect(result).toContain(`<div class="markdown-alert markdown-alert-${type}">`);
	expect(result).toContain(`<svg class="octicon octicon-${icon} mr-2"`);
	expect(result).toContain(`</svg>${title}</p>`);
});

test.each([
	['matches the marker in any case', '> [!wArNiNg]\n> a', 'warning', '<p>a</p>'],
	['allows a hard break after the marker', '> [!NOTE]\\\n> a', 'note', '<p>a</p>'],
	['allows spaces after the marker', '> [!NOTE]  \n> a', 'note', '<p>a</p>'],
	['matches an escaped marker, as GitHub does', '> \\[!NOTE]\n> a', 'note', '<p>a</p>'],
	['keeps inline content of the first line', '> [!NOTE]\n> *a* b', 'note', '<p><em>a</em> b</p>'],
	['allows other blocks after the marker', '> [!TIP]\n> - a', 'tip', '<ul>\n<li>a</li>\n</ul>'],
	['allows a blank line after the marker', '> [!TIP]\n>\n> a', 'tip', '<p>a</p>'],
	[
		'leaves blockquotes inside alerts alone',
		'> [!NOTE]\n>\n> > [!TIP]\n> > a',
		'note',
		'<blockquote>\n<p>[!TIP]\na</p>\n</blockquote>',
	],
])('%s', (_, markdown, type, content) => {
	expect(withoutIcons(markdown)).toBe(
		`<div class="markdown-alert markdown-alert-${type}">\n<p class="markdown-alert-title"><svg />${type[0].toUpperCase() + type.slice(1)}</p>\n${content}\n</div>\n`,
	);
});

test.each([
	['text after the marker on its line', '> [!NOTE] Title\n> a'],
	['an empty alert', '> [!NOTE]'],
	['an empty alert with blank lines', '> [!NOTE]\n>\n>'],
	['an unknown type', '> [!DANGER]\n> a'],
	['a space in the marker', '> [! NOTE]\n> a'],
	['a marker after other content', '> a\n>\n> [!NOTE]\n> b'],
	['a blockquote in a list', '- > [!NOTE]\n  > a'],
	['a blockquote in a blockquote', '> > [!NOTE]\n> > a'],
	['a marker that a definition makes a link', '[!note]: https://example.com\n\n> [!NOTE]\n> a'],
])('leaves %s as a blockquote', (_, markdown) => {
	expect(html(markdown)).toBe(markdownToHtml(markdown));
});

// GitHub leaves them as blockquotes; matching it would mean tracking open HTML tags.
test('renders alerts inside HTML blocks', () => {
	expect(withoutIcons('<details>\n\n> [!NOTE]\n> a\n\n</details>')).toContain(
		'<div class="markdown-alert markdown-alert-note">',
	);
});

test('takes custom titles', () => {
	const result = markdownToHtml('> [!NOTE]\n> a\n\n> [!TIP]\n> b', {
		plugins: [alerts({ titles: { note: 'Hinweis' } })],
	});

	expect(result).toContain('</svg>Hinweis</p>');
	expect(result).toContain('</svg>Tip</p>');
});

test('keeps the position of the blockquote and the attributes that other plugins set', () => {
	const id: Plugin = { name: 'id', blockquote: (node, ctx) => ctx.setAttribute(node, 'id', 'x') };

	expect(markdownToMdast('> [!NOTE]\n> a', { plugins: [id, alerts()] }).children[0]).toMatchObject({
		data: { hName: 'div', hProperties: { id: 'x' } },
		position: { start: { offset: 0 }, end: { offset: 13 } },
	});
});

test('describes the alert with data.hName and data.hProperties in mdast, like remark plugins', () => {
	const plugins = [alerts()];

	expect(markdownToMdast('> [!NOTE]\n> a', { plugins, position: false }).children).toEqual([
		{
			type: 'blockquote',
			data: { hName: 'div', hProperties: { className: ['markdown-alert', 'markdown-alert-note'] } },
			children: [
				{
					type: 'paragraph',
					data: { hProperties: { className: ['markdown-alert-title'] } },
					children: [
						{ type: 'html', value: expect.stringMatching(/^<svg .*<\/svg>$/) },
						{ type: 'text', value: 'Note' },
					],
				},
				{ type: 'paragraph', children: [{ type: 'text', value: 'a' }] },
			],
		},
	]);
	expect(markdownToHast('> [!NOTE]\n> a', { plugins }).children[0]).toMatchObject({
		type: 'element',
		tagName: 'div',
		properties: { className: ['markdown-alert', 'markdown-alert-note'] },
		children: [
			{ type: 'text', value: '\n' },
			{
				tagName: 'p',
				properties: { className: ['markdown-alert-title'] },
				children: [{ type: 'raw' }, { type: 'text', value: 'Note' }],
			},
			{ type: 'text', value: '\n' },
			{ tagName: 'p', children: [{ type: 'text', value: 'a' }] },
			{ type: 'text', value: '\n' },
		],
	});
});
