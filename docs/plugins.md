# Plugins

Ready-made plugins for picomark. They work with both `@picomark/node` and `@picomark/browser`. To write your own, see [writing plugins](writing-plugins.md). To find the plugin that covers one you use now, see the [migration guide](migrating.md#plugins).

## First-party plugins

### Document plugins

These change the parsed document. Pass them in the `plugins` option:

| Package | What it does |
| --- | --- |
| [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) | Gives headings GitHub-style ids (`## Hello world` → `id="hello-world"`), and can add a link to each heading |
| [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme) | Builds a table of contents under a heading such as `## Contents`, or returns its entries to you |
| [`@picomark/plugin-highlight`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-highlight#readme) | Highlights code blocks with the highlighter of your choice, such as Shiki or highlight.js |
| [`@picomark/plugin-external-links`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-external-links#readme) | Adds `rel` and `target` to links that leave your site |
| [`@picomark/plugin-breaks`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-breaks#readme) | Turns line breaks inside paragraphs into `<br />`, as in GitHub comments |
| [`@picomark/plugin-alerts`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-alerts#readme) | Renders GitHub-style alerts (`> [!NOTE]`) as callout boxes |

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';
import { toc } from '@picomark/plugin-toc';

markdownToHtml(markdown, {
	plugins: [
		headingIds({ autolink: true }),
		toc()
	]
});
```

### Syntax plugins

These add new Markdown syntax. Pass them in the `syntax` option:

| Package | What it does |
| --- | --- |
| [`@picomark/plugin-math`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#readme) | Adds math: formulas in text (`$x^2$`) and in blocks between `$$` lines, for KaTeX or MathJax to display |
| [`@picomark/plugin-directives`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-directives#readme) | Adds custom blocks, such as notes and warnings, between `:::note` and `:::` lines. You choose the HTML for each. |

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
