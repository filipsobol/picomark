# Migrating from unified

You can move from unified (remark and rehype) to picomark in two steps. The first takes a few minutes and already makes Markdown processing much faster. It's meant as a middle step: you get the best speed, memory use and bundle size once unified is gone.

| | Static build ([benchmarks](benchmarks.md)) | Long-running server |
| --- | --- | --- |
| Step 1: picomark's parser in your unified pipeline | 5.5–6.5× faster than unified | ~9× faster than unified |
| Step 2: only picomark | 20–30× faster than unified | ~70× faster than unified |

Step 1 was measured with only remark-rehype and rehype-stringify after the parser. The plugins you keep take as long as before, so the more you have, the smaller the gain.

## Step 1: replace the parser

Install `@picomark/node` (or `@picomark/browser`, if unified runs in the browser), and replace `remark-parse`, `remark-gfm` and `remark-frontmatter` with `picomarkParse`. The rest of the pipeline stays:

```ts
import picomarkParse from '@picomark/node/compat';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

const html = String(
	await unified()
		.use(picomarkParse)
		.use(remarkRehype)
		.use(rehypeSlug)
		.use(rehypeStringify)
		.process('# Hello'),
);
```

It takes the [options](../README.md#options) of `markdownToMdast`. If your pipeline didn't use `remark-gfm` or `remark-frontmatter`, disable them with `.use(picomarkParse, { gfm: false, frontmatter: false })`. picomark plugins in `plugins` run before the unified ones, so you can already move plugins over one by one.

Known limits:

- Plugins that extend remark's parser have no effect on picomark's. To parse math and directives, use the [picomark packages](#plugins) instead of `remark-math` and `remark-directive`, as in `.use(picomarkParse, { syntax: [math(), directives()] })`.
- Don't add `remark-parse` after `picomarkParse`, as it would replace the parser again.
- If your pipeline ends with `remark-stringify`, it still needs the remark plugins to know how to write each syntax. After `picomarkParse`, add the ones for the syntax you use: `remark-gfm`, `remark-frontmatter` (with `['yaml', 'toml']`), `remark-math` and `remark-directive`.

## Step 2: replace the pipeline

Each pipeline becomes one function call:

| unified | picomark |
| --- | --- |
| `remark-parse` → `remark-rehype` → `rehype-stringify` | `markdownToHtml(markdown)` |
| `remark-parse` → `remark-stringify` | `markdownToMarkdown(markdown)` |
| `rehype-parse` → `rehype-remark` → `remark-stringify` | `htmlToMarkdown(html)` from `@picomark/node/html` |
| `remark-parse` only, for the mdast tree | `markdownToMdast(markdown)` |
| `remark-parse` → `remark-rehype`, for the hast tree | `markdownToHast(markdown)` |
| `remark-gfm`, `remark-frontmatter` | On by default |
| Raw HTML (`allowDangerousHtml`) | Always kept (unified drops it by default); [sanitize](security.md#sanitizing) untrusted input |

Then replace your plugins with [first-party ones](#plugins) where they exist, and rewrite the rest as [picomark plugins](writing-plugins.md). Many are only a few lines. For example, a simple version of `rehype-slug` (`@picomark/plugin-heading-ids` is the full one):

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

const headingIds: Plugin = {
	name: 'heading-ids',
	heading(node, ctx) {
		ctx.setAttribute(node, 'id', ctx.textContent(node).toLowerCase().replaceAll(' ', '-'));
	},
};

const html = markdownToHtml('# Hello', { plugins: [headingIds] });
// '<h1 id="hello">Hello</h1>\n'
```

picomark plugins work on the Markdown tree, not on the HTML tree, and they're synchronous. If a plugin can't be rewritten that way, keep that pipeline on step 1.

Before you switch, compare the output on your own documents. It isn't byte for byte the same: see the [differences from unified](compatibility.md).

## Plugins

These first-party [plugins](plugins.md) cover plugins of unified, markdown-it and marked:

| Plugin or option | picomark plugin |
| --- | --- |
| `rehype-slug`, `rehype-autolink-headings`, `markdown-it-anchor` | [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) |
| `remark-toc`, `mdast-util-toc`, `markdown-it-toc-done-right` | [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme) |
| `@shikijs/rehype`, `rehype-pretty-code`, `rehype-highlight`, `rehype-prism-plus`, `marked-highlight` | [`@picomark/plugin-highlight`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-highlight#readme) |
| `rehype-external-links`, `remark-external-links`, `markdown-it-link-attributes` | [`@picomark/plugin-external-links`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-external-links#readme) |
| `remark-breaks`, `breaks: true` in markdown-it and marked | [`@picomark/plugin-breaks`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-breaks#readme) |
| `remark-github-blockquote-alert`, `remark-github-alerts`, `markdown-it-github-alerts`, `@mdit/plugin-alert`, `marked-alert` | [`@picomark/plugin-alerts`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-alerts#readme) |
| `remark-math` | [`@picomark/plugin-math`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#readme) |
| `remark-directive` | [`@picomark/plugin-directives`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-directives#readme) |

What to check when you switch:

- **Heading ids:** ids from `markdown-it-anchor` change, for example `C++ & C#` now gets `c--c`, so update links to them. `permalink` becomes `autolink`.
- **Table of contents:** headings get ids, so you don't need a separate slug plugin.
- **Code highlighting:** you pass a `highlight` function that calls the highlighter you already use. Nothing loads or detects languages for you.
- **External links:** `remark-external-links` added `target: '_blank'` and `rel: ['nofollow', 'noopener', 'noreferrer']` by default. To keep that output, pass those options.
- **Alerts:** only GitHub's syntax works, so no custom types or titles.
- **Math:** you still need KaTeX or MathJax to display formulas. A single `$` can always start a formula, as there's no `singleDollarTextMath` option, so write prices as `\$5`.
- **Directives:** the plugin you wrote to turn directives into HTML becomes the `html` option.
- **Options:** some options of the plugins above have no equivalent. Check the picomark plugin's README for the ones it supports.
