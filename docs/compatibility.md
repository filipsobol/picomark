# Differences from unified

To move a project over, see the [migration guide](migrating.md).

picomark follows `remark-parse`, `remark-gfm`, `remark-frontmatter`, `remark-rehype`, `rehype-stringify` and `remark-stringify` for Markdown, and `rehype-parse` and `rehype-remark` for HTML to Markdown. This page covers the differences you're likely to notice, not every edge case, so compare the output on your own documents before you switch.

The ones you're most likely to notice:

- GFM and frontmatter are on by default, and so is raw HTML. [Sanitize](security.md) the output of untrusted Markdown.
- remark and rehype plugins need [`@picomark/node/compat`](migrating.md#step-1-replace-the-parser) or the plain trees.
- You can't add your own Markdown syntax, and MDX isn't supported.
- `markdownToHtml` writes `<br />` and `&amp;`, where `rehype-stringify` writes `<br>` and `&#x26;`.
- `markdownToMarkdown` escapes more characters, joins nested emphasis and writes line breaks in table cells as `<br>`.
- `htmlToMarkdown` leaves out HTML comments and links without content or a label, and writes form fields as plain text.
- Output that gets far too big, and HTML nested too deeply, [throw a `RangeError`](security.md#limits). unified has no such limits.

## When to stay on unified

unified is a general-purpose content compilation ecosystem, and picomark is faster largely because it is narrower in scope. Stay on unified (or keep Step 1 with `@picomark/node/compat`) if you rely on:

- **Other Markdown syntax**, such as MDX or an extension you wrote yourself.
- **Async plugins** (for example, fetching remote metadata or running async highlighters inside the Markdown pass).
- **A full rehype/hast plugin stage** or `VFile` diagnostics/linting (`remark-lint`).
- **Extensive `remark-stringify` customization** (`handlers`, `join`, `unsafe`, `extensions`).

## API

- **One function per job, no processor object.** `markdownToHtml(markdown, options)` replaces `unified().use(...).processSync()`, and likewise `markdownToMdast`, `markdownToHast`, `markdownToMarkdown`, `htmlToMarkdown`, and `htmlToMdast`. Functions accept a string (or a DOM node in `@picomark/browser/html`); none accepts an mdast or hast tree directly. There is no `VFile` and no message log.
- **Synchronous only.** All functions and plugins run synchronously.
- **picomark plugins vs. unified plugins.** picomark plugins receive read-only node views and edit the mdast tree via a context object (see [writing-plugins.md](writing-plugins.md)). Visitors of all plugins interleave per node rather than running one plugin over the whole tree at a time. There is no separate hast plugin stage; plugins can set `data.hName` and `data.hProperties` as in `remark-rehype`, while `hChildren` throws and other `data` fields are dropped. To run existing remark or rehype plugins:
  - use `@picomark/node/compat` as the parser in a unified pipeline, or
  - run them on the plain trees returned by `markdownToMdast()` and `markdownToHast()`, and serialize with `remark-stringify` or `rehype-stringify` (pass `allowDangerousHtml: true` to `rehype-stringify`, since `markdownToHast()` preserves raw HTML as `raw` nodes).
- **GFM and frontmatter are on by default.** remark requires `remark-gfm` and `remark-frontmatter`; picomark enables both by default and uses `{ gfm: false }` or `{ frontmatter: false }` to disable them. Without `remark-frontmatter`, remark treats a leading `---` block as a thematic break and Markdown.
- **Options.** Serializer options keep their names and defaults, but `remark-stringify`'s `fences` (code blocks are always fenced), `ruleRepetition`, `ruleSpaces`, `handlers`, `join`, `unsafe`, and `extensions`, and all options of `rehype-remark` and `rehype-parse` are not supported (transform the tree with a plugin, or the HTML before converting it). Unknown options are silently ignored. Invalid marker choices (such as a bad `bullet` or `emphasis`) throw immediately before parsing, even if the document doesn't use them.
- **Trees.** Positions and `spread` differ in rare cases, mostly in block quotes, footnotes and lists.
- **Line endings are always `\n`,** also in tree values, frontmatter, and Markdown written from files with `\r\n`. Positions still point into the original file.

## HTML output

- **Raw HTML is kept by default.** `remark-rehype` drops raw HTML unless `allowDangerousHtml: true` is passed. Use `{ tagFilter: true }` in `markdownToHtml` for the GFM tag filter (equivalent to `rehype-raw`'s `tagfilter: true`), and [sanitize](security.md#sanitizing) untrusted output.
- **Serialization follows cmark.** Non-empty output ends with `\n`, and picomark writes `&amp;`, `&lt;`, `&quot;` and `<br />`, `<hr />`, `<img … />`, whereas `rehype-stringify` writes `&#x26;`, `&#x3C;`, and `<br>`. Browsers parse both identically.
- **Footnote, table, and task list HTML match remark**, not GitHub.
- **`markdownToHtml` follows GitHub in a few rare cases where `markdownToHast` follows `remark-rehype`,** mostly in image descriptions.

## Parsing

picomark parses like remark, with rare exceptions: where remark doesn't follow the CommonMark or GFM spec, and where the specs are silent but most other parsers, or GitHub for GFM syntax, do something else. Most exceptions are about autolinks, emphasis, strikethrough, unclosed frontmatter, and blocks in unusual places inside lists, footnotes and tables.

## Markdown output (`markdownToMarkdown`)

- **More escapes,** so that the output reads back as the same content. With `gfm: false`, GFM syntax isn't escaped, so only read that Markdown with a parser without GFM.
- **Nested or adjacent emphasis is joined:** `*a _b_ c*` becomes `*a b c*`. The same goes for strong and strikethrough.
- **Spaces and line breaks move out of emphasis, strong and strikethrough:** `<b>a </b>b` becomes `**a** b`.
- **Emoji next to a marker can add a character reference:** `<b>Tip 💡</b>text` becomes `**Tip 💡**&#x74;ext`. Without it, CommonMark doesn't read the text as bold.
- **Line breaks in table cells are written as `<br>`,** where `remark-stringify` writes a space.
- **Blocks inside inline content are written inline** with spaces around them; in table cells, with `<br>` between them, such as the list in `<td><ul>`.
- **Empty paragraphs and lists are left out.** For a visible gap, insert a `thematicBreak` or `html` node with a plugin.
- **Incomplete or invalid nodes from plugins** are repaired, left out or rejected with an error.

## HTML to Markdown (`htmlToMarkdown`, `htmlToMdast`)

The differences in Markdown output apply here too. Also:

- **No rehype plugins or custom handlers.** picomark does not build a hast tree. Transform the resulting mdast tree with a picomark plugin (positions point into the HTML), skip elements with `data-mdast="ignore"`, or pre-process the HTML before converting.
- **Whole documents only.** Input is parsed as a full HTML document (like `rehype-parse` by default). Wrap partial fragments in their required context (e.g., `<tr>` inside `<table>`).
- **GFM is always on**, so tables, task lists, and strikethrough emit GFM syntax.
- **`<base href>` resolution:** link and image URLs resolve against the first `<base href>` only when it is an absolute `http:` or `https:` URL. `javascript:` bases are ignored, and relative bases like `/docs/` do not throw (unlike `rehype-remark`).
- **HTML comments are left out,** WordPress's `<!--more-->` included, so text around them stays together. An editor that loads Markdown as HTML and saves it back loses comments such as `<!-- toc -->`.
- **Lists are tighter.** A nested list alone doesn't add blank lines between items. A list directly inside another list goes into the item before it.
- **URLs are percent-encoded** as `markdownToHtml` writes them (`/a b` becomes `/a%20b`), so they don't change on the next round trip.
- **Elements with `hidden` or an inline `display: none` are left out,** and `<a>` without `href` becomes its content instead of a link.
- **Links without visible content** get their `aria-label` or `title` as text, or are left out. Those that point to the same page (`#…`) are always left out.
- **Form fields become their visible value as plain text.** Passwords, placeholders and hidden inputs are left out.
- **A checkbox in a `<label>` makes a task too,** as in the HTML of editors such as TipTap and CKEditor.
- **`<audio>` and `<video>` become links only for `http:`, `https:` and relative URLs.** Without other content, the link's text is the `title` or the URL.
- **Unusual or invalid HTML is read more like browsers and editors write it,** for example white space, list numbers, code blocks, code languages and cell alignment.

## `@picomark/browser/html`

`@picomark/browser/html` uses the browser's `DOMParser` instead of `parse5` to keep bundles small. Outside browsers, use `@picomark/node/html`, which parses with `parse5`, like unified. Additional differences:

- **No source positions.** The DOM does not record source offsets, so `position` is not an option and returned trees have no `position` fields.
- **Newer HTML standard.** Browsers (such as Chromium) may implement a newer HTML living standard than `parse5`, causing rare inputs (such as formatting inside `<select>`) to convert differently.
- **DOM nodes as input.** `Document` and `DocumentFragment` convert as whole documents; any other DOM node converts on its own like `hast-util-to-mdast` (so loose text isn't wrapped in a paragraph). Attributes are read as written rather than as resolved DOM properties (a relative `href` stays relative). Reading DOM nodes matches `hast-util-from-dom` apart from rare cases like XML documents and `<noscript>`.
- **Web Workers.** They have no `DOMParser`, so use `@picomark/node/html` there.
- **Trusted Types.** On pages that enforce them, pass a DOM node instead of a string. See [Trusted Types](trusted-types.md).
