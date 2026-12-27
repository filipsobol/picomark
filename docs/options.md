# Options

All functions that convert Markdown or HTML, such as `markdownToHtml` and `htmlToMarkdown`, take an object with options as their second argument:

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('~~old~~', { gfm: false }); // '<p>~~old~~</p>\n'
```

Set only the ones you want to change. Not every option works in every function, so this page says where each one does.

## Markdown syntax

The options in this section set which Markdown picomark understands. They work in every function that takes Markdown, except `frontmatter()`, and in [`compat`](migrating.md).

For plain CommonMark, pass `{ gfm: false, frontmatter: false }`.

### `gfm`

```ts
gfm?: boolean; // Default: true
```

Turns on GitHub Flavored Markdown: tables, task lists, strikethrough, footnotes, and links from bare URLs such as `www.example.com`.

### `frontmatter`

```ts
frontmatter?: boolean; // Default: true
```

Frontmatter is a block of metadata at the start of a document, between `---` lines for YAML or `+++` lines for TOML:

```md
---
title: Hello
---

Text
```

With this option on, picomark knows that the block isn't part of the text, so it doesn't show up in the HTML. With `false`, the block is treated as normal Markdown:

```ts
markdownToHtml(markdown);
// '<p>Text</p>\n'

markdownToHtml(markdown, { frontmatter: false });
// '<hr />\n<h2>title: Hello</h2>\n<p>Text</p>\n'
```

To read the metadata, use the [`frontmatter()`](getting-started.md#frontmatter) function. In [plugins](writing-plugins.md#edit-frontmatter) and [syntax trees](getting-started.md#markdown--syntax-tree), it's a `yaml` or `toml` node.

### `breaks`

<span class="since">Introduced in 0.4.0</span>

```ts
breaks?: boolean; // Default: false
```

Normally, a single line break in Markdown doesn't start a new line on the page: browsers show it as a space. With this option on, it does:

```ts
markdownToHtml('one\ntwo');
// '<p>one\ntwo</p>\n'

markdownToHtml('one\ntwo', { breaks: true });
// '<p>one<br />\ntwo</p>\n'
```

`markdownToMarkdown` writes these line breaks as a backslash at the end of the line. In syntax trees, they're `break` nodes (mdast) or `br` elements (hast).

### `syntax`

<span class="since">Introduced in 0.3.0</span>

```ts
syntax?: readonly Syntax[]; // Default: none
```

Turns on extra Markdown syntax, such as math, or changes how existing syntax works, with [syntax plugins](plugins.md#syntax-plugins).

```ts
import { math } from '@picomark/plugin-math';

markdownToHtml('$x^2$', {
	syntax: [math()]
});
```

`htmlToMarkdown` takes this option too. There, it escapes text that looks like that syntax, so that it stays text. `htmlToMdast` doesn't take it.

## Plugins and output

### `plugins`

```ts
plugins?: Plugin[]; // Default: none
```

[Document plugins](plugins.md#document-plugins) to run, in order. It takes picomark plugins, not remark or rehype plugins. To keep those, see [migrating from unified](migrating.md).

Works everywhere except in `/lite`, `/html/lite` and `frontmatter()`.

```ts
import { headingIds } from '@picomark/plugin-heading-ids';

markdownToHtml('# Hello', {
	plugins: [headingIds()]
});
// '<h1 id="hello">Hello</h1>\n'
```

### `allowDangerousHtml`

```ts
allowDangerousHtml?: boolean; // Default: false
```

Keeps raw HTML and comments as they are in the Markdown. Turn it on only for Markdown you trust, or [sanitize the output](security.md#sanitizing).

By default, [raw HTML shows as text](security.md#raw-html-and-links).

Works in `markdownToHtml` and `markdownToHast`.

```ts
const markdown = 'Press <kbd>Esc</kbd>';

markdownToHtml(markdown);
// '<p>Press &lt;kbd&gt;Esc&lt;/kbd&gt;</p>\n'

markdownToHtml(markdown, { allowDangerousHtml: true });
// '<p>Press <kbd>Esc</kbd></p>\n'
```

### `tagFilter`

```ts
tagFilter?: boolean; // Default: false
```

Escapes `<script>`, `<style>`, `<iframe>` and a few other raw HTML tags, so they show up as text instead of running or changing the page. It isn't a [sanitizer](security.md#sanitizing).

It only matters together with [`allowDangerousHtml`](#allowdangeroushtml), or for HTML that plugins add. Without it, all other raw HTML already shows as text.

Works in `markdownToHtml`.

```ts
markdownToHtml('<script>alert(1)</script>', {
	allowDangerousHtml: true,
	tagFilter: true
});
// '&lt;script>alert(1)&lt;/script>\n'
```

### `position`

```ts
position?: boolean; // Default: true
```

Adds to each node [where it is in the source](plugin-api.md#position). Turn it off for more speed.

Works in `markdownToMdast`, `markdownToHast` and `compat`, and in `htmlToMdast` and `htmlToMarkdown` from `@picomark/node/html`.

## Formatting

The options in this section set how `markdownToMarkdown` and `htmlToMarkdown` write Markdown. They have the same names and defaults as in `remark-stringify` and `remark-gfm`. A value that isn't allowed throws.

```ts
import { markdownToMarkdown } from '@picomark/node';

markdownToMarkdown('* one\n* two', { bullet: '-' }); // '- one\n- two\n'
```

### `bullet`

```ts
bullet?: '*' | '+' | '-'; // Default: '*'
```

Marker of bullet lists.

### `bulletOther`

```ts
bulletOther?: '*' | '+' | '-'; // Default: '-', or '*' if `bullet` isn't '*'
```

Marker of a bullet list right after another one, so that the two don't merge. Must differ from `bullet`.

### `bulletOrdered`

```ts
bulletOrdered?: '.' | ')'; // Default: '.'
```

Marker after the numbers of ordered lists.

### `incrementListMarker`

```ts
incrementListMarker?: boolean; // Default: true
```

Counts list numbers up. With `false`, every item repeats the first number.

### `listItemIndent`

```ts
listItemIndent?: 'one' | 'tab' | 'mixed'; // Default: 'one'
```

Space between the marker and the content of list items:

- `'one'`: one space.
- `'tab'`: up to the next tab stop, which is every 4 characters.
- `'mixed'`: like `'tab'` for items with blank lines in or between them, and like `'one'` for others.

```ts
markdownToMarkdown('- one', { listItemIndent: 'tab' }); // '*   one\n'
```

### `emphasis`

```ts
emphasis?: '*' | '_'; // Default: '*'
```

Marker of emphasis: `*text*` or `_text_`.

### `strong`

```ts
strong?: '*' | '_'; // Default: '*'
```

Marker of strong text: `**text**` or `__text__`.

### `fence`

```ts
fence?: '`' | '~'; // Default: '`'
```

Marker of code fences.

### `rule`

```ts
rule?: '*' | '-' | '_'; // Default: '*'
```

Marker of thematic breaks, such as `***`.

### `quote`

```ts
quote?: '"' | "'"; // Default: '"'
```

Quotes around link titles.

### `setext`

```ts
setext?: boolean; // Default: false
```

Underlines headings of level 1 and 2 with `=` and `-`, instead of starting them with `#`.

### `closeAtx`

```ts
closeAtx?: boolean; // Default: false
```

Ends headings with `#`s too, as in `## Title ##`.

### `resourceLink`

```ts
resourceLink?: boolean; // Default: false
```

Always writes links as `[text](url)`, never as `<url>`.

### `tightDefinitions`

```ts
tightDefinitions?: boolean; // Default: false
```

Leaves out the blank lines between link definitions, such as `[docs]: /docs`.

### `firstLineBlank`

```ts
firstLineBlank?: boolean; // Default: false
```

Starts the content of footnotes on its own line, under `[^1]:`.

### `tableCellPadding`

```ts
tableCellPadding?: boolean; // Default: true
```

Adds spaces between the pipes and the content of table cells.

### `tablePipeAlign`

```ts
tablePipeAlign?: boolean; // Default: true
```

Lines up the pipes of tables.

### `stringLength`

```ts
stringLength?: (value: string) => number; // Default: value => value.length
```

Measures text to line up the pipes of tables. Set it if your tables have characters that take up two columns, such as Chinese or emoji. The [`string-width`](https://github.com/sindresorhus/string-width) package works here.
