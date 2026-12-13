import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { breaks } from '../../src/index.ts';

test('turns line endings in paragraphs into breaks', () => {
	expect(markdownToHtml('a\n*b*\nc', { plugins: [breaks()] })).toBe('<p>a<br />\n<em>b</em><br />\nc</p>\n');
});
