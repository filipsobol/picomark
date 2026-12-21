# HTML, mdast and hast output

This page explains how picomark writes HTML, and how it makes plain trees. The [Markdown output](architecture-markdown-output.md) page explains how picomark writes Markdown.

## Two HTML renderers

picomark has two HTML renderers:

| | Fast path | Tree path |
| --- | --- | --- |
| Reads | Blocks and slots | The tree |
| Code | `render/blocks.ts`, `render/inline.ts` | `render/tree.ts` |
| Knows about plugins | No | Yes, about the attributes and element names that plugins set |

Two renderers mean more code. But the fast path's renderer is the reason why picomark is fast without plugins: it never builds anything that it would then have to read again. It's also the only renderer that `/lite` needs.

**Both renderers must write exactly the same HTML.** Adding a plugin that does nothing mustn't change a page. So a change to one renderer nearly always needs the same change in the other. The tests and a fuzzer compare the two. The code they share is in `syntax/`, such as `escapeHtml` and `renderTable`.

Plugins can insert shapes that Markdown can't produce, such as a paragraph inside a link, or a table without rows. `HtmlRenderer` in `render/tree.ts` has to write something sensible for those too.

### Pending nodes

With plugins, the tree renderer can meet [pending nodes](architecture-tree.md#pending-nodes), whose text was never built. `renderPending` (`tree/build.ts`) passes their text to the fast path's `InlineRenderer`. Both renderers share one count of footnote references, so that the footnote numbers still follow the order in the document.

### Attributes from plugins

An attribute that a plugin sets replaces the attribute that picomark would write. The renderer checks for a plugin's attribute before it writes its own, so a replaced URL isn't written at all. This is also a safety measure. Otherwise, a thousand references to a definition with a long URL would count against the output limit, even though the URL never reaches the output.

### Footnotes

Footnotes are numbered in the order of their first reference, not where they're defined, so they can only be written at the end. A footnote can refer to another footnote, which then joins the list while the list is being written. `FootnoteIds` (`syntax/footnote.ts`) hands out the numbers and IDs, and makes sure that no ID is used twice.

## mdast

`toMdast` (`tree/mdast.ts`) copies the tree into plain objects, in the same shape as remark makes them. `fields` decides which fields each kind of node has. Node views use the same function, so a plugin sees the same fields as the output has.

## hast

`toHast` (`tree/to-hast.ts`) makes the same tree as `remark-rehype` would. It doesn't reuse the HTML renderers, because hast has information that HTML text doesn't, such as positions and property names like `className`. Raw HTML goes into `raw` nodes, unparsed.

In a few rare cases, `markdownToHtml` follows GitHub, but `markdownToHast` follows `remark-rehype`. Most of these cases are in image descriptions. The difference is on purpose.

## What must stay true

- **Escape everything that comes from the document.** Use `escapeHtml` for text and attributes, and `urlHtml` for URLs. Raw HTML from the document is the only exception.
- **Check the output while it grows.** Call `budget.fit` in any loop that can write more than it reads, such as a loop that fills up short table rows.
- **No recursion for nesting,** for the same reason as in the parser: trees can be as deep as the document.
