import hljs from 'highlight.js/lib/core';
import hljsJavascript from 'highlight.js/lib/languages/javascript';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import shikiJavascript from 'shiki/langs/javascript.mjs';
import githubLight from 'shiki/themes/github-light.mjs';
import { describe, expect, test } from 'vitest';
import { markdownToHast, markdownToHtml, markdownToMarkdown } from '@picomark/node';
import { highlight } from '../../src/index.ts';

// Marks the code with its language and meta, and leaves blocks without a language as they are.
function stub(code: string, lang: string | null, meta: string | null): string | undefined {
	return lang === null ? undefined : `<b>${lang}|${meta}|${code}</b>`;
}

describe('highlight', () => {
	test('replaces code blocks with the returned HTML', () => {
		const markdown = '```js title="a.js"\nlet a;\n```\n\n- item\n\n  ```css\n  a {}\n  ```\n';

		expect(markdownToHtml(markdown, { plugins: [highlight({ highlight: stub })] })).toBe(
			'<b>js|title="a.js"|let a;</b>\n<ul>\n<li>\n<p>item</p>\n<b>css|null|a {}</b>\n</li>\n</ul>\n',
		);
	});

	test('renders blocks as usual when the callback returns undefined', () => {
		const calls: unknown[] = [];
		const html = markdownToHtml('```\nplain\n```\n\n    indented\n', {
			plugins: [highlight({ highlight: (...args) => void calls.push(args) })],
		});

		expect(html).toBe('<pre><code>plain\n</code></pre>\n<pre><code>indented\n</code></pre>\n');
		expect(calls).toEqual([
			['plain', null, null],
			['indented', null, null],
		]);
	});

	test('passes errors from the callback through', () => {
		const plugin = highlight({
			highlight() {
				throw new Error('unknown language');
			},
		});

		expect(() => markdownToHtml('```x\na\n```', { plugins: [plugin] })).toThrow('unknown language');
	});

	test('wraps the HTML in `<pre><code>` with `wrap`', () => {
		const plugin = highlight({ highlight: (code) => `<i>${code}</i>`, wrap: true });

		expect(markdownToHtml('```a"&<>b\nx\n```\n\n```js\n```\n\n    y\n', { plugins: [plugin] })).toBe(
			'<pre><code class="language-a&quot;&amp;&lt;&gt;b"><i>x</i>\n</code></pre>\n' +
				'<pre><code class="language-js"><i></i></code></pre>\n' +
				'<pre><code><i>y</i>\n</code></pre>\n',
		);
	});

	test('writes the HTML as an HTML block in Markdown and a raw node in hast', () => {
		const plugins = [highlight({ highlight: stub })];

		expect(markdownToMarkdown('```js\na\n```', { plugins })).toBe('<b>js|null|a</b>\n');
		expect(markdownToHast('```js\na\n```', { plugins }).children).toEqual([
			{ type: 'raw', value: '<b>js|null|a</b>' },
		]);
	});
});

describe('highlighters', () => {
	test('Shiki', () => {
		const shiki = createHighlighterCoreSync({
			themes: [githubLight],
			langs: [shikiJavascript],
			engine: createJavaScriptRegexEngine(),
		});
		const plugin = highlight({
			highlight: (code, lang) => shiki.codeToHtml(code, { lang: lang ?? 'text', theme: 'github-light' }),
		});

		expect(markdownToHtml('```js\nlet a\n```\n\n    b\n', { plugins: [plugin] })).toBe(
			'<pre class="shiki github-light" style="background-color:#fff;color:#24292e" tabindex="0"><code>' +
				'<span class="line"><span style="color:#D73A49">let</span><span style="color:#24292E"> a</span></span>' +
				'</code></pre>\n' +
				'<pre class="shiki github-light" style="background-color:#fff;color:#24292e" tabindex="0"><code>' +
				'<span class="line"><span>b</span></span></code></pre>\n',
		);
	});

	test('highlight.js', () => {
		hljs.registerLanguage('javascript', hljsJavascript);

		const plugin = highlight({
			highlight: (code, lang) =>
				lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : undefined,
			wrap: true,
		});

		expect(markdownToHtml('```js\nlet a = "<b>"\n```\n\n```unknown\n<b>\n```\n', { plugins: [plugin] })).toBe(
			'<pre><code class="language-js"><span class="hljs-keyword">let</span> a = ' +
				'<span class="hljs-string">&quot;&lt;b&gt;&quot;</span>\n</code></pre>\n' +
				'<pre><code class="language-unknown">&lt;b&gt;\n</code></pre>\n',
		);
	});
});
