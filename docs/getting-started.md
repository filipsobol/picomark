# Getting started

picomark turns Markdown into HTML, customizes it with plugins, and converts HTML back to Markdown. It follows the CommonMark and GFM specs, and runs in Node.js 22.12+ and modern browsers (ESM only).

Install the package for where your code runs:

```sh
# Node.js, build tools and Web Workers
npm install @picomark/node

# Browsers
npm install @picomark/browser
```

Then turn Markdown into HTML:

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

HTML in the Markdown shows as text. To keep it, use the [`allowDangerousHtml`](options.md#allowdangeroushtml) option.

## Which import should I use?

**1. Pick a package.** Both have the same functions.

- **`@picomark/node`** is for servers, build tools, scripts and Web Workers. It uses an external HTML parser, as Node.js doesn't have one built in.
- **`@picomark/browser`** is for browsers. It's smaller, as it uses the browser's HTML parser. It also supports [Trusted Types](trusted-types.md). The parser needs a DOM, so in Web Workers, use `@picomark/node`.

**2. Pick an entry point.** Each package has five. In browsers, replace `node` with `browser`:

- **`@picomark/node`** turns Markdown into one of three outputs: HTML, formatted Markdown or a syntax tree. It can run [document plugins](plugins.md#document-plugins), which change the parsed document, for example to add heading IDs.
- **`@picomark/node/lite`** only turns Markdown into HTML. It's smaller, but can't run document plugins.
- **`@picomark/node/html`** turns HTML into either Markdown or a syntax tree. It can run document plugins.
- **`@picomark/node/html/lite`** only turns HTML into Markdown. It's smaller, but can't run document plugins.
- **`@picomark/node/compat`** replaces the parser in a unified pipeline that you already have, to make it faster. See [migrating from unified](migrating.md).

[Syntax plugins](plugins.md#syntax-plugins), which add Markdown syntax such as math, work with all five.

Not sure? Start with `lite`. The functions have the same names and give the same output, so if you need more later, you only change the import:

```ts
import { markdownToHtml } from '@picomark/node/lite';
import { htmlToMarkdown } from '@picomark/node/html/lite';
```

### Bundle size

A bundle that uses only `markdownToHtml` or `htmlToMarkdown`, without plugins, has this size when minified and gzipped:

| Entry point | `@picomark/node` | `@picomark/browser` |
| --- | ---: | ---: |
| No suffix | 36.9 kB | 26.5 kB |
| `/lite` | 25.5 kB | 14.8 kB |
| `/html` | 79.1 kB | 25.9 kB |
| `/html/lite` | 62.2 kB | 19.5 kB |

## Plugins

You can extend picomark with plugins. Use one of the [available plugins](plugins.md), for example to highlight code or add a table of contents, or [write your own](writing-plugins.md).

## Frontmatter

`frontmatter` returns the raw YAML or TOML, so you can parse it with the library you prefer:

```ts
import { frontmatter } from '@picomark/node';

frontmatter('---\ntitle: Hello\n---\n# Hello');
// { kind: 'yaml', value: 'title: Hello' }
```

## Markdown → Markdown

`markdownToMarkdown` formats Markdown, or writes it back after plugins changed it. You can choose the [formatting](options.md#formatting):

```ts
import { markdownToMarkdown } from '@picomark/node';

markdownToMarkdown('* a\n\n*b*', {
	bullet: '-',
	emphasis: '_'
});
// '- a\n\n_b_\n'
```

The output always has `\n` line breaks, even if the file had Windows ones (`\r\n`).

## Markdown → syntax tree

`markdownToMdast` and `markdownToHast` return plain objects in the standard [mdast](https://github.com/syntax-tree/mdast) (Markdown) and [hast](https://github.com/syntax-tree/hast) (HTML) formats, for example to [inspect or render them yourself](writing-plugins.md#plain-trees-markdowntomdast-and-markdowntohast):

```ts
import { markdownToMdast } from '@picomark/node';

markdownToMdast('# Hello').children[0].type; // 'heading'
```

## HTML → Markdown

`htmlToMarkdown` turns HTML into Markdown. It can run document plugins, and takes the same [formatting options](options.md#formatting) as `markdownToMarkdown`:

**Setup**

```ts
import { htmlToMarkdown } from '@picomark/node/html';

const markdown = htmlToMarkdown(html);
```

**Input**

```html
<h1>Hello</h1>
<p>Some <em>text</em> and <a href="https://example.com">a link</a>.</p>
```

**Output**

```md
# Hello

Some *text* and [a link](https://example.com).
```

In browsers, it also takes DOM nodes:

```ts
import { htmlToMarkdown } from '@picomark/browser/html';

htmlToMarkdown(document.querySelector('article')!);
```

It keeps what Markdown can express, such as headings, lists, links and tables. Colors, layout and other styling are lost, but the text stays.
