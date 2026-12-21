import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { toc } from '../../src/index.ts';

test('inserts links to the headings after the comment', () => {
	expect(markdownToHtml('<!-- toc -->\n\n## A\n\n### B', { plugins: [toc()] })).toBe(
		'<!-- toc -->\n<ul>\n<li><a href="#a">A</a>\n<ul>\n<li><a href="#b">B</a></li>\n</ul>\n</li>\n</ul>\n<h2 id="a">A</h2>\n<h3 id="b">B</h3>\n',
	);
});
