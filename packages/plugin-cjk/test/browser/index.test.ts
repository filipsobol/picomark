import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser/lite';
import { cjk } from '../../src/index.ts';

test('renders emphasis next to CJK punctuation', () => {
	expect(markdownToHtml('これは**「重要」**です', { syntax: [cjk()] })).toBe(
		'<p>これは<strong>「重要」</strong>です</p>\n',
	);
});
