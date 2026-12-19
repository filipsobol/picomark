# Getting started

picomark turns Markdown into HTML, customizes it with plugins, and converts HTML back to Markdown. It follows the CommonMark and GFM specs, and runs in Node.js 22.12+ and modern browsers (ESM only).

Install the package for where your code runs:

```sh
# Node.js, build tools and Web Workers
npm install @picomark/node

# Web pages
npm install @picomark/browser
```

Then turn Markdown into HTML:

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

picomark doesn't sanitize HTML. [Sanitize the output](security.md#sanitizing) before showing Markdown you don't trust.

## Which import do I need?

**1. Pick a package.** Both have the same functions.

| Package | Use it in | Good to know |
| --- | --- | --- |
| `@picomark/node` | Servers, build tools, scripts and Web Workers | Includes its own HTML parser |
| `@picomark/browser` | Web pages | Smaller, as it uses the browser's HTML parser. Needs a DOM. Supports [Trusted Types](trusted-types.md). |

**2. Pick an entry point.** Add it to the package name, as in `@picomark/node/lite`.

| You want to | Entry point | [Document plugins](plugins.md#document-plugins) | [Syntax plugins](plugins.md#syntax-plugins) | Size (node) | Size (browser) |
| --- | --- | :---: | :---: | ---: | ---: |
| Turn Markdown into HTML | `/lite` | ❌ | ✅ | ~26 kB | ~15 kB |
| Turn Markdown into HTML, Markdown or syntax trees | none | ✅ | ✅ | ~38 kB | ~27 kB |
| Turn HTML into Markdown | `/html/lite` | ❌ | ✅ | ~64 kB | ~21 kB |
| Turn HTML into Markdown or a syntax tree | `/html` | ✅ | ✅ | ~81 kB | ~27 kB |
| Speed up an existing [unified pipeline](migrating.md) | `/compat` | ✅ | ✅ | — | — |

- **Document plugins** change the parsed document, for example to add heading ids or a table of contents.
- **Syntax plugins** add new Markdown syntax, such as math and callouts.

Not sure? Start with `/lite`, and switch when you need document plugins or syntax trees. The output is the same.

Sizes are minified and gzipped, for a bundle that uses only `markdownToHtml` or `htmlToMarkdown`, without plugins.

## Plugins

A document plugin visits Markdown nodes by type and changes them through `ctx`:

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

const headingIds: Plugin = {
	name: 'heading-ids',
	heading(node, ctx) {
		ctx.setAttribute(node, 'id', ctx.textContent(node).toLowerCase().replaceAll(' ', '-'));
	},
};

markdownToHtml('# Hello world', { plugins: [headingIds] });
// '<h1 id="hello-world">Hello world</h1>\n'
```

[First-party plugins](plugins.md) cover common needs such as heading ids, a table of contents, code highlighting, math and callouts. The [plugin guide](writing-plugins.md) has the full API and more examples. It also covers `markdownToMdast` and `markdownToHast`, which return standard syntax trees.

## Frontmatter

`frontmatter` returns the raw YAML or TOML, so you can parse it with the library you prefer:

```ts
import { frontmatter } from '@picomark/node';

frontmatter('---\ntitle: Hello\n---\n# Hello'); // { kind: 'yaml', value: 'title: Hello' }
```

## Markdown → Markdown

`markdownToMarkdown` formats Markdown, or writes it back after plugins changed it. You can choose the [formatting](options.md#formatting):

```ts
import { markdownToMarkdown } from '@picomark/node';

markdownToMarkdown('* a\n\n*b*', { bullet: '-', emphasis: '_' }); // '- a\n\n_b_\n'
```

## HTML → Markdown

`htmlToMarkdown` takes the same formatting options and plugins:

```ts
import { htmlToMarkdown } from '@picomark/node/html';

htmlToMarkdown('<h1>Hello</h1><p>Some <em>text</em> and <a href="https://example.com">a link</a>.</p>');
// '# Hello\n\nSome *text* and [a link](https://example.com).\n'
```

In browsers, it also takes DOM nodes:

```ts
import { htmlToMarkdown } from '@picomark/browser/html';

htmlToMarkdown(document.querySelector('article')!);
```

It converts semantic HTML to clean CommonMark/GFM and drops layout and styling that Markdown can't express (similar to `rehype-remark`).

## Good to know

- picomark is new, and its API may still change before 1.0.
- Everything is synchronous.
- The `plugins` option takes picomark plugins, not remark or rehype plugins. To keep those, see [migrating from unified](migrating.md).
- Your own plugins can change the parsed document, but can't add new Markdown syntax.
