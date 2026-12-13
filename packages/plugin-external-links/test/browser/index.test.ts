import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { externalLinks } from '../../src/index.ts';

test('adds rel and target to external links', () => {
	expect(markdownToHtml('[a](https://a.com) [b](/b)', { plugins: [externalLinks({ target: '_blank' })] })).toBe(
		'<p><a href="https://a.com" rel="nofollow" target="_blank">a</a> <a href="/b">b</a></p>\n',
	);
});
