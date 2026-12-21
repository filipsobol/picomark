# Changelog

picomark is new, and its API may still change before 1.0.

All packages share one version. Changes go under "Unreleased" until the next release, and the release workflow copies each version's section into its GitHub release.

## Unreleased

### Breaking changes

- `@picomark/plugin-toc` no longer adds the list under headings such as `## Contents` by default. Add a `<!-- toc -->` comment where you want it instead. To keep adding it under a heading, set the [`heading` option](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#using-a-heading-instead).
- `@picomark/plugin-toc` no longer replaces the whole section under that heading. It replaces only a list directly under it and keeps everything else.

### Other changes

- New package `@picomark/vite`: a Vite plugin that imports Markdown files as HTML and frontmatter, and can export what plugins find in them, such as a table of contents.
- `@picomark/node` and `@picomark/browser` export two more types: `Syntax`, for the plugins in the `syntax` option, and `NodeType`, for node names such as `'heading'`.
- `@picomark/plugin-toc` with the `heading` option is faster for documents with many matching headings inside quotes or lists.
- URLs in square brackets, such as `[see https://example.com]`, now become links, as in unified. Before, only email addresses did. The text of links and images stays the same.

## 0.4.1

### Performance

- Browser bundles are 3–5% smaller (minified and gzipped).
- `markdownToHtml` with plugins takes up to 10% less time, `markdownToMdast` up to 9% and `markdownToHast` up to 15%.
- `markdownToMarkdown` takes up to 14% less time for small documents, but up to 9% more for very large ones.
- `markdownToHtml` without plugins takes up to 19% less time for documents with Windows line endings (CRLF).
- `@picomark/node` starts 2–3 times as fast. Importing it and converting a first short document takes 6 ms instead of 15 ms, and 4 ms instead of 12 ms with `/lite`. `/html` starts about 15% faster.

### Other changes

- Clearer error in plugins: when `ctx.set` can't change a field, the message now says which fields you can change on that node. For example, setting `url` on a heading tells you that only `depth` and `hName` can be set. Before, it listed the fields of every node type.

## 0.4.0

### Breaking changes

- `@picomark/plugin-breaks` is deprecated and gets no new releases. Use the `breaks` option instead. The only difference in the output is that a line ending written as a character reference, such as `&#10;`, stays text.

### New `breaks` option

`markdownToHtml(markdown, { breaks: true })` turns line breaks in text into `<br />`, as in GitHub comments and chat messages. It's off by default, and also works in `/lite`, `markdownToMdast`, `markdownToHast` and `markdownToMarkdown`.

### Performance

- `markdownToHtml` takes 45–60% less time with the `breaks` option than with `@picomark/plugin-breaks`.
- `directives` is faster: documents made up mostly of directives without labels take 23–34% less time to render. Pages with only a few gain little.

## 0.3.0

### Breaking changes

- The functions that take Markdown now start with `markdownTo`, to match `htmlToMarkdown` and `htmlToMdast`. The old names are removed:

  | Before | Now |
  | --- | --- |
  | `toHtml` | `markdownToHtml` |
  | `toMarkdown` | `markdownToMarkdown` |
  | `toMdast` | `markdownToMdast` |
  | `toHast` | `markdownToHast` |

  Two option types are renamed to match:

  | Before | Now |
  | --- | --- |
  | `Options` | `MarkdownToHtmlOptions` |
  | `MarkdownOptions` | `MarkdownToMarkdownOptions` |

- **Types only:** TypeScript now knows the fields of each node type, so `node.depth` in a `heading` visitor is a number and needs no cast. If your code reads fields of a node whose type it doesn't know, such as one from `node.children`, check `node.type` first. `ctx.set` now checks field names and values, too.
- `node.data` is frozen, like the arrays of a node. Copy it before you change it.
- `externalLinks` now marks reference links after the walk, so it overrides a `rel` or `target` that your own `linkReference` visitor sets. Set them in `after` instead, in a plugin that comes after `externalLinks()`.

### New syntax plugins

- **Math:** write formulas as `$x^2$` in text, or as blocks between `$$` lines. Add `@picomark/plugin-math` to turn it on, and KaTeX or MathJax to display the formulas. It replaces `remark-math`.
- **Callouts and other custom blocks:** wrap content in `:::note` and `:::` to make a note, a warning or any other block, and choose the HTML for each. Add `@picomark/plugin-directives` to turn it on. It replaces `remark-directive`.

Both are off by default. Turn them on with the new `syntax` option: `markdownToHtml(markdown, { syntax: [math(), directives()] })`.

### Plugin API

- `ctx.prepend` and `ctx.append` insert content into a node, even an empty one.
- `ctx.definition` finds the definition of a link or image reference.
- `ctx.getAttribute` reads an attribute that a plugin set.
- `ctx.set(node, 'hName', 'div')` changes the HTML element of a node.

### Existing plugins

- `externalLinks` no longer misses reference links when another plugin changes their definition, or renders another document with the same `externalLinks()`.
- `alerts` keeps the source position of the blockquote in `markdownToMdast` and `markdownToHast`, and attributes that other plugins set on it. It no longer replaces the blockquote, so `blockquote` visitors that run before it don't see the finished alert.

### Fixes

- `markdownToHtml` now adds or leaves out `<p>` correctly in lists that a plugin changed and then copied.
- `markdownToMdast` no longer keeps the whole Markdown in memory through attributes that plugins set.

### Performance

- `markdownToHtml` is faster with plugins.
- `markdownToHast` is faster.
- Smaller bundles, most of all with `/lite` and `/html/lite`.

## 0.2.0

The first release.

- `@picomark/node` and `@picomark/browser`: Markdown to HTML, mdast and hast, Markdown to Markdown, and HTML to Markdown, with CommonMark 0.31.2 and GFM 0.29.
- Plugins: `@picomark/plugin-alerts`, `@picomark/plugin-breaks`, `@picomark/plugin-external-links`, `@picomark/plugin-heading-ids`, `@picomark/plugin-highlight` and `@picomark/plugin-toc`.
- `@picomark/node/compat`, to use picomark's parser in a unified pipeline while you migrate.
