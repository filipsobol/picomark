import { expect, test } from 'vitest';
import type * as Browser from '@picomark/browser';
import type * as Html from '@picomark/browser/html';

type Page = Window & { markdown: typeof Browser; html: typeof Html; trustedTypes: unknown };

// Loads @picomark/browser in a page with this Content Security Policy.
async function open(csp: string, script = ''): Promise<Page> {
	const frame = document.createElement('iframe');
	const url = (file: string) => new URL(`../../browser/src/${file}`, import.meta.url).href;
	const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));

	frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}">
<script>${script}</script>
<script type="module">
import * as markdown from '${url('index.ts')}';
import * as html from '${url('html.ts')}';
Object.assign(window, { markdown, html });
</script><p>a <b>b</b> &amp;copy;</p>`;
	document.body.append(frame);
	await loaded;

	return frame.contentWindow as unknown as Page;
}

const ENFORCED = "require-trusted-types-for 'script'";

test.each([
	['enforced', ENFORCED],
	['enforced, with picomark allowed', `${ENFORCED}; trusted-types picomark`],
	['not enforced, with picomark not allowed', 'trusted-types other'],
])('Trusted Types %s: Markdown and DOM nodes convert', async (_, csp) => {
	const { markdown, html, document } = await open(csp);

	expect(markdown.markdownToHtml('&copy; &amp; &nope; &notit;')).toBe('<p>© &amp; &amp;nope; &amp;notit;</p>\n');
	expect(markdown.markdownToMarkdown('&copy;')).toBe('©\n');
	expect(html.htmlToMarkdown(document.querySelector('p')!)).toBe('a **b** \\&copy;\n');
});

test('Trusted Types enforced: HTML strings throw, and documents parsed with a policy of the page convert', async () => {
	const { html, document } = await open(
		ENFORCED,
		`const own = trustedTypes.createPolicy('own', { createHTML: (html) => html });
window.parsed = new DOMParser().parseFromString(own.createHTML('<h1>a</h1><noscript><p>b</p></noscript>'), 'text/html');`,
	);

	expect(() => html.htmlToMarkdown('<p>a</p>')).toThrow();
	expect(html.htmlToMarkdown((document.defaultView as unknown as { parsed: Document }).parsed)).toBe('# a\n\nb\n');
});

test('Trusted Types enforced, with picomark not allowed: named character references throw, unless a default policy allows them', async () => {
	const csp = `${ENFORCED}; trusted-types default`;
	const strict = await open(csp);
	const lenient = await open(csp, "trustedTypes.createPolicy('default', { createHTML: (html) => html });");

	expect(strict.markdown.markdownToHtml('# a')).toBe('<h1>a</h1>\n');
	expect(() => strict.markdown.markdownToHtml('&copy;')).toThrow();
	expect(lenient.markdown.markdownToHtml('&copy;')).toBe('<p>©</p>\n');
});
