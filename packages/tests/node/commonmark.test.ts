import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/node';
import { readJson } from './helpers.ts';

type Example = { example: number; section: string; markdown: string; html: string };

const examples: Example[] = readJson('spec.json');

// GFM's extended autolinks link these URLs and email addresses, which CommonMark leaves as text.
const GFM_AUTOLINKS = new Set([602, 606, 608, 611, 612]);

for (const { example, section, markdown, html } of examples) {
	test(`${example}: ${section}`, () => {
		expect(markdownToHtml(markdown, { allowDangerousHtml: true, gfm: false, frontmatter: false })).toBe(html);

		const gfm = expect(markdownToHtml(markdown, { allowDangerousHtml: true, frontmatter: false }), 'with GFM');

		if (GFM_AUTOLINKS.has(example)) {
			gfm.not.toBe(html);
		} else {
			gfm.toBe(html);
		}
	});
}
