import { expect, test } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { highlight } from '../../src/index.ts';

test('replaces code blocks with the returned HTML', () => {
	const plugin = highlight({ highlight: (code, lang) => `<pre class="${lang}">${code}</pre>` });

	expect(markdownToHtml('```js\nlet a\n```', { plugins: [plugin] })).toBe('<pre class="js">let a</pre>\n');
});
