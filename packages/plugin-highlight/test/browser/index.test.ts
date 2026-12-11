import { expect, test } from 'vitest';
import { toHtml } from '@picomark/browser';
import { highlight } from '../../src/index.ts';

test('replaces code blocks with the returned HTML', () => {
	const plugin = highlight({ highlight: (code, lang) => `<pre class="${lang}">${code}</pre>` });

	expect(toHtml('```js\nlet a\n```', { plugins: [plugin] })).toBe('<pre class="js">let a</pre>\n');
});
