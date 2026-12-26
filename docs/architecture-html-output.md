# HTML, mdast and hast output

This page explains how picomark writes HTML, and how it makes plain trees. The [Markdown output](architecture-markdown-output.md) page explains how picomark writes Markdown.

## Two HTML renderers

picomark has two HTML renderers:

| | Fast path | Tree path |
| --- | --- | --- |
| Reads | What the [parser](architecture-parser.md) found | The tree |
| Code | `render/blocks.ts`, `render/inline.ts` | `render/tree.ts` |
| Handles document plugins | No | Yes, including the attributes and element names that they set |

Two renderers mean more code. But without document plugins, the fast path saves the time and memory that a tree would take. Its renderer is also the only one that `/lite` needs.

**Both renderers must write exactly the same HTML.** Adding a document plugin that does nothing mustn't change a page. So a change to one renderer nearly always needs the same change in the other. The tests and the `paths` fuzzer (`pnpm fuzz --only paths`) compare the two. Code that both renderers use, such as `escapeHtml` and `urlHtml`, is in `syntax/`.

Plugins can insert shapes that Markdown can't produce, such as a paragraph inside a link, or a table without rows. `HtmlRenderer` in `render/tree.ts` must write reasonable HTML for these shapes too.

### Pending nodes

The tree can contain [pending nodes](architecture-tree.md#pending-nodes): paragraphs, headings and tables whose text no plugin needed, so it was never turned into nodes. For these, `renderPending` (`tree/build.ts`) passes the text to the fast path's `InlineRenderer`. Both renderers must share one count of footnote references, or the footnote numbers would no longer follow the order in the document.

### Attributes from plugins

An attribute that a plugin sets replaces the attribute that picomark would write. So before the renderer writes an attribute of its own, it must check with `sets` that no plugin has set it. Otherwise, the element would have the attribute twice.

### Footnotes

Footnotes are numbered in the order of their first reference, not in the order of their definitions. So they can only be written at the end. `FootnoteIds` (`syntax/footnote.ts`) hands out the numbers and IDs for both HTML renderers and for hast.

## mdast

`toMdast` (`tree/mdast.ts`) copies the tree into plain objects with the same shape as remark's. `fields` decides which fields each kind of node has. The [views](architecture-tree.md#views) that plugins get use `fields` too, so plugins see the same fields as the output has.

## hast

`toHast` (`tree/to-hast.ts`) makes the same tree as `remark-rehype`, except for [raw HTML and unsafe links](security.md#raw-html-and-links), and a few rare cases. It shares only a few decisions with `render/tree.ts`, such as which links render as text (`linkTarget`) and the IDs of footnotes. The rest is separate, because hast has information that HTML text doesn't, such as positions. So a change to the HTML usually needs the same change in `toHast`.

In a few rare cases, HTML and hast differ on purpose: `markdownToHtml` follows GitHub, but `markdownToHast` follows `remark-rehype`.

## What must stay true

- **Escape everything that comes from the document.** Use `escapeHtml` for text and attributes, and `urlHtml` for URLs. Raw HTML goes through `renderHtml` (`syntax/raw-html.ts`), and only `allowDangerousHtml` or the `TRUSTED` flag, for `raw` nodes from plugins, keeps it.
- **Block unsafe URLs in links and images** with `unsafeUrl` (`syntax/link.ts`), before they're percent-encoded. `linkTarget` does this for the tree. No option turns this off.
- **Decide about raw HTML when writing the output, not when parsing.** Plugins, mdast and Markdown output need the original, for example to find `<!-- toc -->`.
- **Check the size of the output while it grows.** Call `budget.fit` in any loop that can write much more than it reads, such as a loop that adds missing cells to short table rows. The [Limits](architecture-packages.md#limits) section explains why.
- **Don't use recursion for nested nodes.** A document can have thousands of nested quotes or lists, and recursion that deep overflows the call stack.
