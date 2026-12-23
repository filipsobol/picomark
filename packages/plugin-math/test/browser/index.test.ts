import { expect, test } from 'vitest';
import { htmlToMarkdown } from '@picomark/browser/html/lite';
import { markdownToHtml } from '@picomark/browser/lite';
import { math, mathml } from '../../src/index.ts';

const syntax = [math()];

test('renders math, and escapes text that looks like it', () => {
	expect(markdownToHtml('$x^2$', { syntax })).toBe('<p><code class="language-math math-inline">x^2</code></p>\n');
	expect(htmlToMarkdown('<p>$5 and $6</p>', { syntax })).toBe('\\$5 and \\$6\n');
});

test('leaves MathML alone', () => {
	const formula = '<math><mo>*</mo><mi>a</mi><mo>*</mo></math>';

	expect(markdownToHtml(formula, { allowDangerousHtml: true, syntax: [mathml()] })).toBe(`<p>${formula}</p>\n`);
});
