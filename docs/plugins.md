# Plugins

Plugins for picomark's `plugins` option. They work with both `@picomark/node` and `@picomark/browser`. To write your own, see [writing plugins](writing-plugins.md). To find the plugin that covers one you use now, see the [migration guide](migrating.md#plugins).

```ts
import { toHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';
import { toc } from '@picomark/plugin-toc';

toHtml(markdown, { plugins: [headingIds({ autolink: true }), toc()] });
```

## First-party plugins

| Package | What it does |
| --- | --- |
| [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) | Gives headings GitHub-style ids (`## Hello world` → `id="hello-world"`), and can add a link to each heading |
| [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme) | Builds a table of contents under a heading such as `## Contents`, or returns its entries to you |
| [`@picomark/plugin-highlight`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-highlight#readme) | Highlights code blocks with the highlighter of your choice, such as Shiki or highlight.js |
| [`@picomark/plugin-external-links`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-external-links#readme) | Adds `rel` and `target` to links that leave your site |
| [`@picomark/plugin-breaks`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-breaks#readme) | Turns line breaks inside paragraphs into `<br />`, as in GitHub comments |
| [`@picomark/plugin-alerts`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-alerts#readme) | Renders GitHub-style alerts (`> [!NOTE]`) as callout boxes |

## Third-party plugins

None yet. To list your plugin here, open a pull request.
