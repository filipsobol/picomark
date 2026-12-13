import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { directives } from '../../src/index.ts';

test('renders directives', () => {
	const syntax = [directives({ html: ({ attributes }) => ({ hName: 'aside', hProperties: attributes }) })];

	expect(markdownToHtml(':::note[*a*]{title="b &amp; c"}\nd\n:::', { syntax })).toBe(
		'<aside title="b &amp; c">\n<p><em>a</em></p>\n<p>d</p>\n</aside>\n',
	);
});
