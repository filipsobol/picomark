# Migrating from unified

You can move from unified (remark and rehype) to picomark in two steps. The first takes a few minutes and already makes Markdown processing much faster. It's meant as a middle step: you get the best speed, memory use and bundle size once unified is gone.

Our [benchmarks](benchmarks.md) show how much faster each step makes your pipeline, compared to unified alone:

| | Static build | Long-running server |
| --- | ---: | ---: |
| Step 1: picomark's parser in your unified pipeline | over 5× | over 8× |
| Step 2: only picomark | over 20× | over 60× |

Step 1 was measured with only `remark-rehype` and `rehype-stringify` after the parser. The plugins you keep take as long as before, so the more you have, the smaller the gain.

## How far to go

**Stay on unified** if you use MDX, Markdown syntax of your own, or `remark-lint`. picomark has plugins for [math and directives](plugins.md#syntax-plugins), but you can't add other syntax.

**Stop at step 1** if you need:

- rehype plugins that you can't replace or rewrite
- async plugins, such as ones that fetch data
- `handlers`, `join`, `unsafe` or `extensions` of `remark-stringify`

**Do both steps** if you don't use any of these. You can then remove unified completely, which gives you the biggest speedup.

## Step 1: replace the parser

Install `@picomark/node` (or `@picomark/browser`, if unified runs in the browser), and replace `remark-parse`, `remark-gfm` and `remark-frontmatter` with `picomarkParse`. The rest of the pipeline stays:

```diff ts
+import picomarkParse from '@picomark/node/compat';
 import rehypeSlug from 'rehype-slug';
 import rehypeStringify from 'rehype-stringify';
-import remarkFrontmatter from 'remark-frontmatter';
-import remarkGfm from 'remark-gfm';
-import remarkParse from 'remark-parse';
 import remarkRehype from 'remark-rehype';
 import { unified } from 'unified';

 const html = String(
 	await unified()
-		.use(remarkParse)
-		.use(remarkGfm)
-		.use(remarkFrontmatter, ['yaml', 'toml'])
+		.use(picomarkParse)
 		.use(remarkRehype)
 		.use(rehypeSlug)
 		.use(rehypeStringify)
 		.process('# Hello'),
 );
```

It takes the [options](options.md) of `markdownToMdast`. If your pipeline didn't use `remark-gfm` or `remark-frontmatter`, disable them with `.use(picomarkParse, { gfm: false, frontmatter: false })`. picomark plugins in `plugins` run before the unified ones, so you can already move plugins over one by one.

Known limits:

- remark plugins that add or change Markdown syntax, such as `remark-math` and `remark-directive`, don't work with picomark's parser. For math, directives and CJK emphasis, use the [picomark packages](#plugins) instead, as in `.use(picomarkParse, { syntax: [math(), directives(), cjk()] })`.
- Don't add `remark-parse` after `picomarkParse`, as it would replace the parser again.
- If your pipeline outputs Markdown (with `remark-stringify`) instead of HTML, keep `remark-gfm` and `.use(remarkFrontmatter, ['yaml', 'toml'])`. picomark does the parsing, but without them `remark-stringify` throws an error when it has to write a table or frontmatter, for example. If you use math or directives, keep `remark-math` and `remark-directive` for the same reason.

## Step 2: replace the pipeline

The second step removes unified completely. You replace the pipeline with a picomark function, and your remark and rehype plugins with picomark ones.

Start with the pipeline itself, which becomes one function call:

| unified | picomark |
| --- | --- |
| `remark-parse` → `remark-rehype` → `rehype-stringify` | `markdownToHtml(markdown)` |
| `remark-parse` → `remark-stringify` | `markdownToMarkdown(markdown)` |
| `rehype-parse` → `rehype-remark` → `remark-stringify` | `htmlToMarkdown(html)` from `@picomark/node/html` |
| `remark-parse` only, for the mdast tree | `markdownToMdast(markdown)` |
| `remark-parse` → `remark-rehype`, for the hast tree | `markdownToHast(markdown)` |

You don't need a replacement for `remark-gfm` and `remark-frontmatter`, as both are on by default.

By default, raw HTML in the Markdown shows as text, while unified drops it. If your pipeline sets `allowDangerousHtml`, set [`allowDangerousHtml: true`](options.md#allowdangeroushtml) in picomark too. Links to URLs such as `javascript:` always become plain text, while unified keeps them.

Then replace your plugins with [first-party ones](#plugins) where they exist. For example, `headingIds()` replaces `rehype-slug`:

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';

const html = markdownToHtml('# Hello', {
	plugins: [headingIds()]
});
// '<h1 id="hello">Hello</h1>\n'
```

Rewrite the rest as [picomark plugins](writing-plugins.md). Many are only a few lines. They work on the Markdown tree, not on the HTML tree, and they're synchronous.

Before you switch, compare the output on your own documents. It isn't byte for byte the same: see the [differences from unified](compatibility.md).

## Plugins

The table shows what to use in picomark instead of plugins and options of other libraries. Some of it is [built in](plugins.md#built-in-features), and the rest are [first-party plugins](plugins.md#first-party-plugins):

| Elsewhere | In picomark |
| --- | --- |
| `remark-gfm`, `markdown-it-footnote`, `markdown-it-task-lists`, `marked-footnote` | Built in, on by default |
| `remark-frontmatter`, `markdown-it-front-matter` | Built in, on by default. [`frontmatter()`](getting-started.md#frontmatter) returns it. |
| `allowDangerousHtml` in `remark-rehype` and `rehype-stringify`, `html` in markdown-it, `allowHtml` in TanStack Markdown | Built-in [`allowDangerousHtml: true`](options.md#allowdangeroushtml) option |
| `tagfilter` in `rehype-raw` | Built-in [`tagFilter: true`](options.md#tagfilter) option |
| `turndown` with `turndown-plugin-gfm` | [`htmlToMarkdown`](getting-started.md#html--markdown) |
| `rehype-slug`, `rehype-autolink-headings`, `markdown-it-anchor` | [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) |
| `remark-toc`, `mdast-util-toc`, `markdown-it-toc-done-right` | [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme) |
| `@shikijs/rehype`, `rehype-pretty-code`, `rehype-highlight`, `rehype-prism-plus`, `marked-highlight` | [`@picomark/plugin-highlight`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-highlight#readme) |
| `rehype-external-links`, `remark-external-links`, `markdown-it-link-attributes` | [`@picomark/plugin-external-links`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-external-links#readme) |
| `remark-breaks`, `breaks: true` in markdown-it and marked | Built-in [`breaks: true`](options.md#breaks) option |
| `remark-github-blockquote-alert`, `remark-github-alerts`, `markdown-it-github-alerts`, `@mdit/plugin-alert`, `marked-alert` | [`@picomark/plugin-alerts`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-alerts#readme) |
| `remark-math` | [`@picomark/plugin-math`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#readme) |
| `remark-directive` | [`@picomark/plugin-directives`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-directives#readme) |
| `remark-cjk-friendly`, `remark-cjk-friendly-gfm-strikethrough` | [`@picomark/plugin-cjk`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-cjk#readme) |

What to check when you switch:

- **Heading IDs:** IDs from `markdown-it-anchor` change, for example `C++ & C#` now gets `c--c`, so update links to them. `permalink` becomes `autolink`.
- **Table of contents:** headings get IDs, so you don't need a separate slug plugin. The plugin adds the list after a `<!-- toc -->` comment, so replace placeholders of markdown-it plugins, such as `[[toc]]`, with it. To add it under the same headings as `remark-toc`, set `heading: '(table[ -]of[ -])?contents?|toc'`. Unlike `remark-toc`, it replaces only a list directly under the heading, so other text in that section stays.
- **Code highlighting:** you pass a `highlight` function that calls the highlighter you already use. Nothing loads or detects languages for you.
- **External links:** `remark-external-links` added `target: '_blank'` and `rel: ['nofollow', 'noopener', 'noreferrer']` by default. To keep that output, pass those options.
- **Alerts:** only GitHub's syntax works, so no custom types or titles.
- **Math:** you still need KaTeX or MathJax to display formulas. A single `$` can always start a formula, as there's no `singleDollarTextMath` option, so write prices as `\$5`.
- **Directives:** the plugin you wrote to turn directives into HTML becomes the `html` option.
- **Options:** some options of the plugins above have no equivalent. Check the picomark plugin's README for the ones it supports.
