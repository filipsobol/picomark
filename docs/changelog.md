# Changelog

picomark is new, and its API may still change before 1.0.

All packages share one version. Changes go under "Unreleased" until the next release, and the release workflow copies each version's section into its GitHub release.

## Unreleased

### Fixes

`htmlToMarkdown` and `htmlToMdast` now keep more of the page:

- **Text from Google Docs:** pasted text is no longer all bold and in one paragraph.
- **Blocks in bold or italic:** each block is now formatted on its own. Before, `<b><p>one</p><p>two</p></b>` became `**one two**`.
- **Lists and tables in links, bold, italic or strikethrough:** they stay lists and tables. Before, their text ended up in one item, cell or line.
- **Tables for layout:** tables with `role="presentation"` or `role="none"`, and tables that contain another table, are replaced by their content. Before, headings and lists in them became plain text.
- **Table captions:** a `<caption>` is now a paragraph before the table. Before, it was lost.
- **Frames:** an `<iframe>` without a `title` is now a link with its URL as the text. Before, it was lost. Frames with URLs such as `javascript:` are now left out.
- **Code languages:** the language of a code block is now also read from `data-language` and `data-lang`, as some syntax highlighters write it.
- **Images without a URL:** they are replaced by their `alt` text. Before, `<img alt="x">` became `![x]()`.
- **Selected options** now use the label shown in the dropdown. For example, `<option label="New York">NY</option>` becomes `New York`.

## 0.5.1

### New `@picomark/plugin-cjk` package

The new [`@picomark/plugin-cjk`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-cjk#readme) makes bold, italic and strikethrough work next to punctuation in Chinese, Japanese and Korean text, as in `**この文は重要です。**次`.

### New `@picomark/eslint-parser` package

The new [`@picomark/eslint-parser`](https://github.com/filipsobol/picomark/tree/main/packages/eslint-parser#readme) makes ESLint lint Markdown files faster, by using picomark as the parser of [`@eslint/markdown`](https://github.com/eslint/markdown):

```ts
plugins: { markdown: withPicomark(markdown) }
```

Lint results are the same except in rare cases, such as a reference link with a blank label (`[foo][ ]`). See the [known differences](https://github.com/filipsobol/picomark/tree/main/packages/eslint-parser#known-differences).

### Performance

- `markdownToHtml` without document plugins is about 9–15% faster on servers and in static site builds with many files.
- `@picomark/plugin-toc` is faster for documents without a `<!-- toc -->` comment, unless you use its `heading` or `onEntries` option.
- Browser bundles are smaller: about 2–3% for `markdownToHtml` and 5% for `htmlToMarkdown` (minified and gzipped).

### Fixes

- **Memory use:** `markdownToHtml` now needs much less memory for some documents written to overload it, such as those with a huge, mostly empty table or thousands of links to the same very long URL. The size of the output was already limited, but creating it could take about 1 GB of memory for 1 MB of Markdown, which could crash a process with little memory.
- **Tables in lists:** `markdownToMarkdown` and `htmlToMarkdown` no longer add blank lines around a table in a list item, unless Markdown needs them. When rendered, these blank lines added space between the items of the list. With `setext: true`, a heading right after such a table now starts with `#`.
- **Line breaks in image descriptions:** `markdownToMarkdown` and `markdownToHast` now replace a hard line break in the description of an image with a space. Before, they joined the words around it, so `one` and `two` on separate lines became `onetwo`. `markdownToHtml` was already correct.
- **Footnotes in image descriptions:** `markdownToHtml` now ignores footnote references in image descriptions, as in `![photo[^1]](photo.jpg)`. Before, they added a link from the footnote back to the text, and that link didn't work. `markdownToHast` was already correct.
- **Code blocks with one empty line:** `markdownToMarkdown` and `markdownToHast` now keep the line if it's the only one in the code block. Before, the code block was empty.
- **Obsolete HTML elements:** `htmlToMarkdown` and `htmlToMdast` now keep the text of obsolete elements that browsers still show, such as `<menuitem>`. Before, they removed it.
- **Plugins that change tables:** `markdownToHtml` no longer loses the text of table rows that a plugin wraps in another element, such as `<tfoot>`. It also no longer throws an error for rows in a link, or loses cells if a plugin adds a table to a table cell.
- **Blank lines in lists:** if one block in a list item needs a blank line around it, `markdownToMarkdown` and `htmlToMarkdown` now put blank lines between all blocks in that item. Before, formatting the output again added the missing ones.
- **Lists next to each other:** `markdownToMarkdown` and `htmlToMarkdown` no longer merge two lists if the second one has an item that starts with a thematic break (`***`) and there's another list right before them.
- **Backslashes in tables:** with `tableCellPadding: false`, `markdownToMarkdown` and `htmlToMarkdown` now add a space after a backslash at the end of a table cell. Before, GitHub didn't show such a table as a table.
- **Plugins that change task list items:** `markdownToHtml` now gives a list the class `contains-task-list` only if one of its items is an `<li>` with the class `task-list-item`, as `markdownToHast` and `remark-rehype` do.
- **Plugins that add empty tables:** `markdownToMarkdown` now keeps a table without rows separate from a paragraph before it in a list item. Before, the table became a part of the paragraph.
- **Plugins that add lists:** `markdownToMarkdown` no longer merges two lists in a task list item if a plugin puts an empty paragraph between them.
- **Deeply nested headings in a table of contents:** `@picomark/plugin-toc` no longer throws an error for headings with thousands of nested elements, such as emphasis.
- **HTML elements with thousands of attributes:** `htmlToMarkdown` and `htmlToMdast` from `@picomark/browser/html` are now much faster on them, as they could freeze the page for seconds. They now read only the first 1,000 attributes of each element.
- **NUL characters in plugins:** `ctx.source` now has `�` instead of NUL characters (`U+0000`), as the CommonMark spec requires. The HTML output already had `�`.

### Other changes

- All `@picomark` packages now require exactly the same version of each other, so update them together.
- `markdownToMarkdown` and `htmlToMarkdown` add spaces to table cells so that the columns line up, but not if the tables are very large. This size limit is now slightly lower. It only matters if the tables in a document have more than 1 million characters in total.

## 0.5.0

### Breaking changes

#### Safe by default

Many Markdown libraries keep raw HTML and links such as `javascript:` in their output, and leave it to you to sanitize it. picomark did the same, and its docs asked you to sanitize the output if you don't trust the Markdown. We think a safe default is better, so you now opt in to raw HTML when you need it.

The new default applies to `markdownToHtml`, `markdownToHast`, `/lite` and `@picomark/vite`. `markdownToMdast`, `markdownToMarkdown` and `/compat` still keep raw HTML and links, because they return a syntax tree or Markdown, not HTML. If you turn their result into HTML with another tool, [sanitize it](https://picomark.dev/docs/security#sanitizing) if you don't trust the Markdown.

1. **Raw HTML now shows as text.** HTML comments are removed from the output. `<br>` stays HTML, as it's the only way to break a line in a table cell. To keep all HTML and comments, as before, set [`allowDangerousHtml`](https://picomark.dev/docs/options#allowdangeroushtml). Use it for Markdown you trust, or together with a sanitizer:

    ```ts
    markdownToHtml('Press <kbd>Esc</kbd>');
    // '<p>Press &lt;kbd&gt;Esc&lt;/kbd&gt;</p>\n'

    markdownToHtml('Press <kbd>Esc</kbd>', { allowDangerousHtml: true });
    // '<p>Press <kbd>Esc</kbd></p>\n'
    ```

2. **Unsafe links now become text.** For example, `[click me](javascript:…)` becomes `click me`. The same goes for `vbscript:`, `file:` and `data:` URLs, and images with such URLs become their description. PNG, JPEG, GIF and WebP images in `data:` URLs stay. If you need one of the other URLs, write the link or image as HTML and set `allowDangerousHtml`.

3. **Plugins must use `raw` nodes to add HTML.** Before, `html` nodes were used both for HTML in the document and for HTML that plugins add, such as icons. picomark now shows `html` nodes as text, because the document may come from someone you don't trust. Icons from plugins would then show as text too. That's why HTML from plugins now has its own node type, `raw`, which picomark adds to the page unchanged.

    If you wrote a plugin that adds HTML, or if you pass HTML to `autolink.content` of `headingIds`, change the node type from `html` to `raw`:

    ```ts
    // Before
    ctx.append(node, { type: 'html', value: '<svg>…</svg>' });

    // Now
    ctx.append(node, { type: 'raw', value: '<svg>…</svg>' });
    ```

    picomark doesn't escape `raw` nodes, so don't put text from the document in one. [Use other nodes](https://picomark.dev/docs/plugin-api#text-from-the-document) for it instead.

    If your plugin has an `html` visitor, it no longer gets the HTML that other plugins add. Add a `raw` visitor if you need that HTML too. The [plugin docs](https://picomark.dev/docs/plugin-api#raw-and-html-nodes) describe both node types.

    If you use picomark's own plugins, update them together with picomark.

#### Table of contents

- `@picomark/plugin-toc` no longer adds the list under headings such as `## Contents` by default. Add a `<!-- toc -->` comment where you want it instead. To keep adding it under a heading, set the [`heading` option](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#using-a-heading-instead).
- With the `heading` option, `@picomark/plugin-toc` no longer replaces the whole section under the heading. It only replaces a list directly under the heading, and keeps everything else.

### New `@picomark/vite` package

`@picomark/vite` is a Vite plugin that lets you import Markdown files. Vite converts the files when it builds or serves your site, so picomark isn't in your bundle:

```ts
import { html, frontmatter } from './page.md';
```

You can also export what other plugins find in a file, such as its table of contents. See [Using with Vite](https://picomark.dev/docs/vite) for the setup.

### New `mathml` plugin

Markdown can contain formulas written in MathML, such as `<math><mi>x</mi></math>`. By default, picomark reads the text inside them as Markdown, which can break them. The new `mathml` plugin in `@picomark/plugin-math` keeps formulas as they're written:

```ts
import { mathml } from '@picomark/plugin-math';

const markdown = '<math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math>';

// Without the plugin, the two `*` turn into emphasis
markdownToHtml(markdown, { allowDangerousHtml: true });
// '<p><math><mi>a</mi><mo><em></mo><mi>b</mi><mo></em></mo><mi>c</mi></math></p>\n'

// With the plugin, the formula stays as it is
markdownToHtml(markdown, { allowDangerousHtml: true, syntax: [mathml()] });
// '<p><math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math></p>\n'
```

Formulas are raw HTML, so they show as text unless you set `allowDangerousHtml`. This option keeps all other HTML too, so [sanitize the output](https://picomark.dev/docs/security#sanitizing) if you don't trust the Markdown. See [the plugin's page](https://picomark.dev/docs/plugin-math#mathml) for more details.

### Other changes

- `@picomark/node` and `@picomark/browser` export three more types: `Syntax`, for the plugins in the `syntax` option, `NodeType`, for node names such as `'heading'`, and `MarkdownToHastOptions`, for the options of `markdownToHast`.
- Fixed a rare bug in `markdownToMarkdown` with `tableCellPadding: false`, where HTML from a plugin could merge two table cells into one.
- `@picomark/plugin-toc` with the `heading` option is faster for documents with many matching headings inside quotes or lists.
- URLs in square brackets, such as `[see https://example.com]`, now become links, as in unified. Before, only email addresses did. URLs in the text of a link or image still don't become links.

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
