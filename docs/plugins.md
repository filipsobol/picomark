# Plugins

This page lists the ready-made plugins for picomark. They work with both `@picomark/node` and `@picomark/browser`. To write your own, see [writing plugins](writing-plugins.md). To find the plugin that covers one you use now, see the [migration guide](migrating.md#plugins).

Plugins must have the same version as your other `@picomark` packages, so update them together.

## Built-in features

You don't need a plugin for these features, although other libraries often do:

| Feature | How to use it |
| --- | --- |
| Tables, strikethrough, task lists, footnotes and links from bare URLs | On by default, `gfm: false` turns them off |
| Frontmatter (YAML and TOML) | Left out of the HTML by default. [`frontmatter()`](getting-started.md#frontmatter) returns it. |
| Line breaks as `<br />` | `breaks: true` |
| Raw HTML in Markdown | Shows as text by default. To keep it as HTML, set [`allowDangerousHtml: true`](options.md#allowdangeroushtml). |
| GitHub's filter for tags such as `<script>` | `tagFilter: true`, together with `allowDangerousHtml` |
| Formatting Markdown | [`markdownToMarkdown`](getting-started.md#markdown--markdown) |
| HTML to Markdown | [`htmlToMarkdown`](getting-started.md#html--markdown) |

See [options](options.md) for all settings and their defaults.

## First-party plugins

### Document plugins

Document plugins change the parsed document. Pass them in the `plugins` option:

| Package | What it does |
| --- | --- |
| [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) | Gives headings GitHub-style IDs (`## Hello world` → `id="hello-world"`), and can add a link to each heading |
| [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme) | Builds a table of contents where you put a `<!-- toc -->` comment, or returns its entries to you |
| [`@picomark/plugin-highlight`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-highlight#readme) | Highlights code blocks with the highlighter of your choice, such as Shiki or highlight.js |
| [`@picomark/plugin-external-links`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-external-links#readme) | Adds `rel` and `target` to links that leave your site |
| [`@picomark/plugin-alerts`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-alerts#readme) | Renders GitHub-style alerts (`> [!NOTE]`) as callout boxes |

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';
import { toc } from '@picomark/plugin-toc';

markdownToHtml(markdown, {
	plugins: [
		toc(),
		headingIds({ autolink: true })
	]
});
```

### Syntax plugins

Syntax plugins add new Markdown syntax, or change how existing syntax works. Pass them in the `syntax` option:

| Package | What it does |
| --- | --- |
| [`@picomark/plugin-math`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#readme) | Lets you write math formulas in text (`$x^2$`) or as blocks between `$$` lines. KaTeX or MathJax then displays them. |
| [`mathml` in `@picomark/plugin-math`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#mathml) | Keeps formulas in `<math>` elements (MathML) as they're written. |
| [`@picomark/plugin-directives`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-directives#readme) | Adds custom blocks, such as notes and warnings, between `:::note` and `:::` lines. You choose the HTML for each. |
| [`@picomark/plugin-cjk`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-cjk#readme) | Makes bold, italic and strikethrough work next to punctuation in Chinese, Japanese and Korean text, as in `**この文は重要です。**次`. |

```ts
import { markdownToHtml } from '@picomark/node';
import { directives } from '@picomark/plugin-directives';
import { math } from '@picomark/plugin-math';

markdownToHtml(markdown, {
	syntax: [
		math(),
		directives()
	]
});
```
