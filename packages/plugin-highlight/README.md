# @picomark/plugin-highlight

The `highlight` plugin highlights code blocks with the highlighter of your choice, such as [Shiki](https://shiki.style), [highlight.js](https://highlightjs.org) or [Prism](https://prismjs.com).

```sh
npm install @picomark/plugin-highlight
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`. It passes the code, language and meta of each fenced and indented code block to your `highlight` function, and writes the HTML it returns in place of the block. picomark is synchronous, so `highlight` must be too.

The plugin doesn't load languages or themes, detect languages, or highlight inline code. Your `highlight` function decides what to do with each block, including blocks without a language. Line numbers, highlighted lines and titles from the meta are up to your highlighter or its transformers.

The HTML in the examples below is indented to make it easier to read. The real output has no extra spaces or line breaks.

### Shiki

Use Shiki's [synchronous API](https://shiki.style/guide/sync-usage). Its `<pre>` replaces the whole block.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { highlight } from '@picomark/plugin-highlight';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import javascript from 'shiki/langs/javascript.mjs';
import githubLight from 'shiki/themes/github-light.mjs';

const shiki = createHighlighterCoreSync({
	themes: [githubLight],
	langs: [javascript],
	engine: createJavaScriptRegexEngine()
});

const shikiPlugin = highlight({
	highlight: (code, lang) => {
		const isLoaded = lang && shiki.getLoadedLanguages().includes(lang);

		return shiki.codeToHtml(code, {
			lang: isLoaded ? lang : 'text',
			theme: 'github-light'
		});
	}
});

const html = markdownToHtml(markdown, {
	plugins: [shikiPlugin]
});
```

**Input**

````md
```js
const a = 1;
```
````

**Output**

```html
<pre
	class="shiki github-light"
	style="background-color:#fff;color:#24292e"
	tabindex="0"
>
	<code>
		<span class="line">
			<span style="color:#D73A49">const</span>
			<span style="color:#005CC5"> a</span>
			<span style="color:#D73A49"> =</span>
			<span style="color:#005CC5"> 1</span>
			<span style="color:#24292E">;</span>
		</span>
	</code>
</pre>
```

Shiki transformers work as usual. To pass them the meta, add `meta: { __raw: meta ?? undefined }` to the `codeToHtml` options.

### highlight.js and Prism

highlight.js and Prism return only the highlighted code. With `wrap: true`, picomark puts it in the same `<pre><code class="language-…">` it writes for plain code blocks. Return `undefined` for languages the highlighter doesn't know, and the block renders as usual.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { highlight } from '@picomark/plugin-highlight';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';

hljs.registerLanguage('javascript', javascript);

const hljsPlugin = highlight({
	highlight: (code, lang) =>
		lang && hljs.getLanguage(lang)
			? hljs.highlight(code, { language: lang }).value
			: undefined,
	wrap: true
});

const html = markdownToHtml(markdown, {
	plugins: [hljsPlugin]
});
```

**Input**

````md
```js
const a = 1;
```
````

**Output**

```html
<pre>
	<code class="language-js">
		<span class="hljs-keyword">const</span>
		a =
		<span class="hljs-number">1</span>;
	</code>
</pre>
```

`wrap` adds only the `language-…` class. highlight.js themes use the `hljs` class on `<code>` for the background and text color, and Prism themes expect the `language-…` class on `<pre>` too. If your theme needs those, return the whole `<pre>` from `highlight` instead.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `highlight` | required | `(code, lang, meta) => string \| undefined`. `lang` is the first word of the fence's info string, and `meta` the rest. Both are `null` when missing, also for indented code. Return `undefined` to render the block as usual. |
| `wrap` | `false` | Wraps the returned HTML in `<pre><code class="language-…">`. Without it, the HTML replaces the whole block. |

## Good to know

- The plugin writes what `highlight` returns as raw HTML, without escaping or sanitizing it. Highlighters escape the code themselves, but if you build the HTML yourself, escape the code and the language. The HTML must be complete, not an opening tag without its closing one.
- Errors that `highlight` throws, such as Shiki's error for a language it hasn't loaded, aren't caught.
- The plugin is meant for HTML output. `markdownToMarkdown` writes the highlighted HTML as an HTML block instead of the fenced code, and `markdownToHast` returns it as a `raw` node.
