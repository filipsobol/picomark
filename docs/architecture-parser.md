# The Markdown parser

This page explains how Markdown becomes blocks, and how the text in them becomes links, emphasis and code.

The parser works in two steps. First, the block parser finds the structure of the document. Then the inline parser handles the text of each block, one block at a time. The second step can't start earlier, because a link such as `[docs][d]` may depend on a definition at the end of the document.

![How picomark handles the line `# Hi *you*`. The block parser finds a heading, and the inline parser splits its text into slots. The fast path writes HTML from the slots. The tree path makes nodes from them, which plugins can change.](public/architecture/heading.svg)

## Blocks

`Blocks` in `parse/block.ts` reads one line at a time. It keeps a stack of the blocks that are still open, from the document down to the innermost block. For `> - a`, the stack holds the document, a quote, a list, a list item and a paragraph. Each line goes through three steps:

1. **Continue:** `continueContainers` (`parse/block-continue.ts`) checks which open blocks the line belongs to. For example, a quote needs a `>`, and a list item needs enough indentation.
2. **Open:** `#openBlocks` looks at the rest of the line and opens new blocks, such as a heading or another list. Some blocks, such as a heading, take the whole line, so the line skips step 3.
3. **Add:** `#addLine` adds the rest of the line to the innermost block.

Step 1 doesn't close the blocks that the line doesn't belong to, because the line may still continue a paragraph inside them. Plain text after a paragraph in a quote or a list item belongs to that paragraph, even without the `>` or the indentation. The CommonMark spec calls this _lazy continuation_. Otherwise, those blocks are closed before the line adds anything.

Running these steps for every line would waste time, so there are two shortcuts:

- `skipLines` jumps over lines that can't change anything, for example all lines before the next possible closing fence.
- At the top level, `Blocks.parse` handles blank lines itself. It only does so without a tree, as it doesn't record source positions. It must give the same blocks as the three steps.

### How blocks are stored

`BlockData` (`parse/block-data.ts`) keeps all blocks in one typed array, in the order they appear in the document. Each block also stores where it ends: the position of the first block after it and its contents, or the end of the array.

![The Markdown of a quote with a list and a paragraph, and the array that holds its blocks. Each block stores where it ends. The list, number 2, ends before 5, so number 5 is the first block after the list.](public/architecture/blocks.svg)

This is enough to walk the blocks as a tree, so blocks don't need lists of their children. Where possible, the text of a block is a range of the source. If its lines started with `>` or indentation, the text is a new string without them.

A definition (`[d]: /docs`) looks like a paragraph until the paragraph ends. So when a paragraph closes, `stripDefinitions` takes the definitions out of it.

### Loose lists

A list is loose if there's a blank line between two of its items, or between two blocks in the same item. The parser checks this when it adds a block after a blank line. Blank lines inside a quote or directive don't count for the lists around it.

## Inline content

`Inline.collect` (`parse/inline.ts`) reads the text of one block from start to end. A single regular expression finds the next character that could matter, such as `*`, `[` or a backtick. `specialFor` (`parse/inline-scan.ts`) leaves out characters that can't matter in the current document. For example, it leaves out `!` if the document has no `![`.

### Slots

The result is a list of _slots_. A slot is a piece of the text, with a note on what the piece is. The slots are in the order of the text. For example, `Hi *all*, see [docs][d] &amp;` with a definition for `d` gives these slots:

| Slot | Text | Kind |
| --- | --- | --- |
| 0 | `Hi ` | Plain text |
| 1 | `*` | Delimiter: emphasis opens after it |
| 2 | `all` | Plain text |
| 3 | `*` | Delimiter: emphasis closes before it |
| 4 | `, see ` | Plain text |
| 5 | `[` | Start of a link to `/docs` |
| 6 | `docs` | Plain text |
| 7 | `][d]` | End of the link |
| 8 | ` ` | Plain text |
| 9 | `&amp;` | Text with a different value: `&` |

Two classes read slots. `InlineRenderer` writes HTML from them, and `InlineBuilder` (`tree/inline-tree.ts`) makes tree nodes from them. So one parser serves both paths.

`InlineRenderer.render` writes plain text, code spans, HTML tags, and simple links and emphasis straight to HTML, without slots. Links and emphasis are simple if they only have plain text, code spans and HTML tags inside. This makes most paragraphs, headings and table cells faster, as many of them have nothing else. At the first other construct, `Inline.collect` takes over from that position.

Slots never move. The parser only knows whether a `*` is emphasis once it finds the matching `*`. A `[` is only a link if the right text follows its `]`. When the parser finds out, it adds a note to the slots that already exist. Nothing has to be inserted.

Only a URL in brackets, as in `[see https://example.com]`, makes the parser read a text twice. Links can't contain other links, so the first scan skips the URL until it's clear that the brackets aren't a link or image. The second scan then links it.

### Emphasis

`parse/inline-delimiters.ts` pairs up `*`, `_` and `~`, with the algorithm from the CommonMark spec. A run is one or more of the same character in a row, such as `**`. Runs wait in a list until the end of the text, or until a link around them closes. Then `resolveDelimiters` matches each closing run with the nearest run that can open it.

## One module per syntax

`syntax/` has one file for each construct, such as `table.ts` and `heading.ts`. Each file holds most of the code for its construct, from parsing to writing HTML, so you can read or change the construct in one place. The function names follow a pattern:

| Name | What it does |
| --- | --- |
| `atxHeadingStart`, `fenceStart` | Opens a block, if one starts on the current line |
| `parseCodeSpan`, `parseAutolink` | Adds slots, if the construct starts at the current position |
| `renderCodeSpan`, `renderTable` | Writes HTML on the fast path |
| `renderCodeSpanNode`, `enterTable` | Writes HTML from the tree |

These functions take the parser or renderer as their first parameter. Import only its type, with `import type`. The parsers and renderers import these modules, so importing the class itself would make a circle.

## Syntax plugins

Plugins can turn on math, container directives, MathML and CJK emphasis. `common/syntax.ts` describes their hooks.

- **Math:** core already knows how to find `$…$` and `$$`, because they work almost like code. The plugin turns on this part of the parser, and says what math becomes in HTML, mdast and Markdown.
- **Directives:** the plugin parses the opening line, such as `:::note[Title]{.wide}`, and calls `openDirective` (`syntax/directive.ts`) to open the block. Core handles the closing line and the blocks inside.
- **MathML:** formulas in `<math>` are raw HTML, which core already finds. The plugin only makes core keep a whole formula together. Core asks the plugin at the two places where raw HTML normally ends: at a blank line in an HTML block, and after a single tag in text. If a formula is still open, the HTML goes on, so core doesn't read the formula as Markdown. The Markdown writer asks the plugin too, because it must know which blank lines don't end an HTML block. Formulas become normal `html` nodes, so later code treats them like all other raw HTML.
- **CJK emphasis:** the plugin only changes where a run of `*` or `~` can open and close. The Markdown writer asks the plugin too, so that it doesn't encode characters around a marker that works as it is.

An app can have two copies of core: one that the plugin imports, and one that the main package imports. So code that a hook imports from core can't rely on anything that was set up in the main package's copy. For example, only that copy can decode named character references such as `&copy;`. The parser therefore passes its `unescape` function to the `start` hook, so that the plugin doesn't import its own.

## Source positions

Only trees need source positions. `BlockTree` (`parse/block-tree.ts`) collects them, next to `BlockData`. `/lite` never creates a `BlockTree`, so its bundles don't include that code.

The text of a block isn't always one range of the source, because the parser cuts out `>` and indentation. So each line gets an _anchor_: where the line starts in the text, and where that is in the source. `sourceOffset` (`syntax/shared.ts`) uses the anchors to map a position in the text back to the source.

## What must stay true

- **Parsing takes linear time, on any input.** Each search either moves forward, or remembers that it failed. For example, when a code span has no closing backticks, the parser remembers that there are none. Otherwise, a thousand unclosed code spans would each search the rest of the text. A new search needs the same care.
- **No recursion for nesting.** Markdown can nest thousands of levels deep, and recursion would overflow the stack. Use the stack of open blocks, or a loop. Directives are the exception: they may use recursion, because the plugin limits how deep they nest.
- **One inline scan at a time.** All calls share the arrays behind the slots, so that each paragraph doesn't allocate its own. Finish reading the slots of one text before you scan the next one.
- **The fast path and the tree path read the same slots.** If a new construct needs a different value in the tree, check `inline.tree`, as `parseCodeSpan` does. The exception is simple text, which `InlineRenderer.render` writes without slots. It uses the same functions as the parser, such as `scanCodeSpan` and `resolveLink`, so make changes there.

The [Rules for hot paths](development.md#rules-for-hot-paths) section of the development guide explains how to keep this code fast.
