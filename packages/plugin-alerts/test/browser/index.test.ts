import { expect, test } from 'vitest';
import { toHtml } from '@picomark/browser';
import { alerts } from '../../src/index.ts';

test('renders an alert', () => {
	expect(toHtml('> [!TIP]\n> a', { plugins: [alerts()] }).replace(/<svg .*?<\/svg>/, '<svg />')).toBe(
		'<div class="markdown-alert markdown-alert-tip">\n<p class="markdown-alert-title"><svg />Tip</p>\n<p>a</p>\n</div>\n',
	);
});
