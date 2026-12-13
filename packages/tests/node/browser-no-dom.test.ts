import { expect, test } from 'vitest';
import { frontmatter, markdownToHast, markdownToHtml, markdownToMarkdown, markdownToMdast } from '@picomark/browser';

// Node has no DOM, like Web Workers.
test("@picomark/browser's Markdown functions throw a clear error where there's no DOM, even without character references", () => {
	for (const convert of [markdownToHtml, markdownToMdast, markdownToMarkdown, markdownToHast]) {
		expect(() => convert('a')).toThrow(
			"picomark: @picomark/browser needs a DOM, which this runtime doesn't have. Use @picomark/node instead.",
		);
	}

	expect(frontmatter('---\na: 1\n---\n')).toStrictEqual({ kind: 'yaml', value: 'a: 1' });
});
