# Trusted Types

[Trusted Types](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API) is a browser feature that protects pages against cross-site scripting (XSS). Pages turn it on with a Content Security Policy (CSP):

```
Content-Security-Policy: require-trusted-types-for 'script'
```

The browser then refuses plain strings where they could run code, such as in `element.innerHTML = html`. It only accepts values from a policy, a small function that the page trusts.

This page only matters if you use `@picomark/browser` on a page that turns on Trusted Types. `@picomark/node` runs outside the browser, so Trusted Types never apply to it.

## What works

On a page that enforces Trusted Types:

- **Functions that take Markdown work,** and so does `compat`.
- **`htmlToMarkdown` and `htmlToMdast` work with a DOM node,** except for [`<noscript>`](#noscript).
- **With a string, `htmlToMarkdown` and `htmlToMdast` throw a `TypeError`.** [Pass a DOM node](#converting-html-strings) instead.

## Allowing the `picomark` policy

A CSP can list which policies the page allows, with `trusted-types`. If yours does, add `picomark` to the list:

```
Content-Security-Policy: require-trusted-types-for 'script'; trusted-types my-app picomark
```

Without it, Markdown with a named character reference, such as `&amp;` or `&copy;`, throws a `TypeError`.

If the page only lists policies without enforcing Trusted Types, or uses `Content-Security-Policy-Report-Only`, nothing throws. But you get a violation report until `picomark` is on the list.

If the page has a `default` policy, the browser passes blocked strings to it instead of throwing right away.

If the page loads more than one copy of picomark, for example in two separate bundles, also add `'allow-duplicates'`. Otherwise, only the first copy can create its policy.

## What the `picomark` policy does

picomark asks the browser what a named character reference stands for, such as `©` for `&copy;`. It parses a tiny piece of HTML for that, outside the page. The policy exists only for this:

```js
trustedTypes.createPolicy('picomark', {
	createHTML: (name) => `<i title="&${name.replace(/[^\dA-Za-z]/g, '')};">`
});
```

It takes a name, not HTML, and drops everything except letters and digits. Whatever it's called with, the only HTML it can produce is an `<i>` element whose title holds `&`, ASCII letters and digits, and `;`.

## Showing the HTML

`markdownToHtml` returns a plain string that isn't sanitized, so the browser refuses it as well. Sanitize it, and let the sanitizer return a trusted value. With [DOMPurify](https://github.com/cure53/DOMPurify):

```ts
import { markdownToHtml } from '@picomark/browser';
import DOMPurify from 'dompurify';

element.innerHTML = DOMPurify.sanitize(markdownToHtml(markdown), {
	RETURN_TRUSTED_TYPE: true
});
```

DOMPurify has its own policy, `dompurify`. Add it to your list too, if you have one.

## Converting HTML strings

picomark doesn't have a policy for HTML strings, because it would have to accept any HTML. That decision belongs to your page. Parse the string with a policy of your own, and pass the document to picomark:

```js
import { htmlToMarkdown } from '@picomark/browser/html';

const policy = trustedTypes.createPolicy('html-to-markdown', {
	createHTML: (html) => html
});

export function convert(html) {
	const trusted = policy.createHTML(html);
	const page = new DOMParser().parseFromString(trusted, 'text/html');

	return htmlToMarkdown(page);
}
```

`DOMParser` doesn't run scripts or load images. But this policy accepts any HTML, so keep it private to this module, use it only for this, and don't insert the parsed document into your page.

## `<noscript>`

In a page with scripting, browsers keep the content of `<noscript>` as text. picomark has to parse that text, which throws a `TypeError` under Trusted Types. This only affects nodes from the live page. Documents from `DOMParser`, as above, are fine.

To convert part of the live page, remove those elements from a copy first:

```js
const copy = document.querySelector('article').cloneNode(true);

copy.querySelectorAll('noscript').forEach((element) => element.remove());

htmlToMarkdown(copy);
```
