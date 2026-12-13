import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { headingIds } from '../../src/index.ts';

test('adds ids and links', () => {
	expect(
		markdownToHtml('# Héllo wörld\n\n# Héllo wörld', { plugins: [headingIds({ autolink: { behavior: 'wrap' } })] }),
	).toBe(
		'<h1 id="héllo-wörld"><a href="#h%C3%A9llo-w%C3%B6rld">Héllo wörld</a></h1>\n<h1 id="héllo-wörld-1"><a href="#h%C3%A9llo-w%C3%B6rld-1">Héllo wörld</a></h1>\n',
	);
});
