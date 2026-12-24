import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { markdownToHtml as liteToHtml } from '@picomark/node/lite';
import { cjk } from '../../src/index.ts';

const syntax = [cjk()];

test('changes emphasis only when it is on', () => {
	const markdown = '**この文は重要です。**次';

	expect(markdownToHtml(markdown)).toBe('<p>**この文は重要です。**次</p>\n');
	expect(markdownToHtml(markdown, { syntax })).toBe('<p><strong>この文は重要です。</strong>次</p>\n');
	expect(liteToHtml(markdown, { syntax })).toBe('<p><strong>この文は重要です。</strong>次</p>\n');
});

test.each([
	['これは**「重要」**です\n', '<p>これは<strong>「重要」</strong>です</p>\n'],
	['これは*「重要」*です\n', '<p>これは<em>「重要」</em>です</p>\n'],
	['これは~~「重要」~~です\n', '<p>これは<del>「重要」</del>です</p>\n'],
])('writes %j without character references', (markdown, html) => {
	expect(markdownToHtml(markdown, { syntax })).toBe(html);
	expect(markdownToMarkdown(markdown, { syntax })).toBe(markdown);
	expect(htmlToMarkdown(html, { syntax })).toBe(markdown);
});

test('writes character references where the plugin changes nothing', () => {
	const html = '<p>a<strong>(b)</strong>c</p>';

	expect(htmlToMarkdown(html, { syntax })).toBe(htmlToMarkdown(html));
});

test('text stays text', () => {
	const markdown = 'これは\\*\\*「重要」\\*\\*です\n';

	expect(markdownToMarkdown(markdown, { syntax })).toBe(markdown);
	expect(htmlToMarkdown('<p>これは**「重要」**です</p>', { syntax })).toBe(markdown);
});
