# Architecture

This page explains how picomark works inside, for contributors. It follows a document from input to output. Each of the other pages in this section explains one part in detail. The [Where to make a change](#where-to-make-a-change) section lists which files to edit for common changes.

`@picomark/core` does nearly all the work. `@picomark/node` and `@picomark/browser` are thin packages around it. They add the two things that depend on where picomark runs, as the [Node.js and browsers](#nodejs-and-browsers) section explains.

A document takes one of two paths through the code:

- **The fast path** turns Markdown into HTML without building a syntax tree. `markdownToHtml` takes it when the `plugins` option is empty. The `/lite` entry points always take it.
- **The tree path** handles everything else. It parses the input into a tree, runs plugins on the tree, and writes the output from the tree.

![The four stages of picomark, from top to bottom: input, parse, edit and write. Without plugins, Markdown goes from the parser straight to HTML. Everything else goes through a tree, which plugins can change.](public/architecture/layers.svg)

HTML input can only become Markdown or mdast. Markdown input can become any output.

The file paths on the architecture pages are relative to `packages/core/src/`, unless they name a package.

## Markdown to HTML, the fast path

`markdownToHtml` in `lite.ts` works in four steps:

1. It removes a byte order mark (BOM), turns every line ending into `\n`, and every NUL character into U+FFFD. Then it finds where the [frontmatter](options.md) ends.
2. `Blocks.parse` (`parse/block.ts`) goes through the document line by line and finds its blocks, such as paragraphs, lists and code. It doesn't parse the text inside the blocks yet. On the way, it collects link definitions and footnotes.
3. `renderBlocks` (`render/blocks.ts`) goes through the blocks and writes their HTML. For the text in each block, `Inline.collect` (`parse/inline.ts`) finds the links, emphasis and code, and `InlineRenderer` (`render/inline.ts`) writes them. Simple text skips `Inline.collect`.
4. `renderFootnotes` adds the footnotes at the end, in the order of their first reference.

The text is parsed only after all blocks, because a link such as `[text][label]` can use a definition from the end of the document.

The [Markdown parser](architecture-parser.md) page explains steps 2 and 3 in detail.

## Markdown to anything else, through the tree

On the tree path, `parse` in `tree/build.ts` uses the same two parsers as the fast path. It also records what only trees need: source positions, and the definitions as nodes. The nodes go into a `Tree` (`tree/arena.ts`). A `Tree` is an [arena](architecture-tree.md#the-arena): one typed array holds all the nodes, instead of one object per node.

Then `runPlugins` (`tree/visit.ts`) runs the plugins, and one of the writers makes the output:

| Function | Writer |
| --- | --- |
| `markdownToHtml` with plugins | `renderTree` in `render/tree.ts` |
| `markdownToMarkdown` | `renderMarkdown` in `markdown/writer.ts` |
| `markdownToMdast` | `toMdast` in `tree/mdast.ts` |
| `markdownToHast` | `toHast` in `tree/to-hast.ts` |

Unlike the fast path, the tree path parses the source with its original line endings, so that positions match the user's file. The output still has only `\n`, as on the fast path.

`markdownToHtml` with plugins mixes both paths. The text of a paragraph, heading or table becomes nodes only when a plugin needs those nodes. Otherwise, the fast path's renderer writes the text.

To learn more about the tree path, see [the tree and plugins](architecture-tree.md), [HTML, mdast and hast output](architecture-html-output.md) and [Markdown output](architecture-markdown-output.md).

## HTML to Markdown

`htmlToMarkdown` and `htmlToMdast` work in five steps:

1. `read` parses the HTML. Each package has its own `read`, in its `html-read.ts`. It copies what the converter needs into a `Hast` (`html/hast.ts`), which is another typed array.
2. `minifyWhitespace` (`html/minify.ts`) collapses white space the way browsers do.
3. `Converter` (`html/converter.ts`) turns the elements into a `Tree`, the same kind of tree that Markdown input becomes.
4. Plugins run, except in `/html/lite`.
5. `renderMarkdown` or `toMdast` writes the output, as for Markdown input.

The [HTML input](architecture-html-input.md) page explains these steps in detail.

## Where plugins fit in

- **Document plugins** (the `plugins` option) run on the tree, after parsing and before writing. They always see mdast nodes, even when the input is HTML. They never see the HTML output.
- **Syntax plugins** (the `syntax` option) add hooks to the parsers and writers, which `common/syntax.ts` describes. Syntax plugins need no tree, so they work in `/lite` too. The hooks depend on the internals of the parser, so they're private, and only picomark's own packages use them.

## Node.js and browsers

| | `@picomark/node` | `@picomark/browser` |
| --- | --- | --- |
| Goal | Speed | Small bundles |
| Named character references (`&copy;`) | Its own table | The browser's HTML parser |
| HTML input | A string, parsed by `parse5` | A string, parsed by `DOMParser`, or a DOM node |
| Source positions of HTML nodes | Yes, when a plugin or the result can use them | No, because the DOM doesn't have them |

The [Packages, limits and tests](architecture-packages.md) page explains how the code is split into packages and entry points.

## Limits

A few kilobytes of hostile input could produce gigabytes of output. To prevent this, each call gets a `Budget` (`common/budget.ts`), which depends on the size of its input. Each node uses up part of the budget, and writers check the size of their output while it grows. Content that plugins add counts as input too. The [Limits](security.md#limits) section of the security page has the numbers.

## Inside unified pipelines

`/compat` is a parser plugin for unified. It runs `markdownToMdast`, including the picomark plugins, and passes the mdast tree to the remark and rehype plugins that come after it. No picomark function accepts an mdast tree as its input.

## Where to make a change

| Change | Where |
| --- | --- |
| New [inline syntax](#new-inline-syntax), [block syntax](#new-block-syntax) or [node type](#new-node-type) | Several places, listed in the sections below |
| New parsing option | `SyntaxOptions` in `lite.ts`. `Blocks` reads the option and passes it on to `Inline`. An option that applies before block parsing, such as `frontmatter`, is read in both `lite.ts` and `tree/build.ts`. |
| New formatting option | `MarkdownStyle` and `markdownSettings` in `markdown/options.ts`, then `markdown/writer.ts` |
| New `ctx` method or plugin hook | The type in `tree/plugin.ts`, and the code in `Walk` in `tree/visit.ts` |
| New field for `ctx.set` | `tree/set-field.ts`, and the type in `tree/plugin.ts` |
| Markdown output that parses back into a different tree | `markdown/escape.ts` if a character needs escaping. `markdown/normalize.ts` if Markdown can't express the shape of the tree. `markdown/spacing.ts` if two blocks merge. |
| HTML element that's converted wrongly | `HANDLER_GROUPS` in `html/converter.ts`. For a new attribute, also `ATTRIBUTES` in `html/hast.ts`. |
| New limit | `common/budget.ts` for the size of the output, `tree/visit.ts` for plugins, or `html/hast.ts` for HTML |
| New entry point | `exports` in the `package.json` of the package, and `packages/tests/node/entries.test.ts` |
| Ready-made plugin | A new package. The [Adding a package](development.md#adding-a-package) section of the development guide explains how. |

Document each new option on the [Options](options.md) page, each new limit on the [Security and limits](security.md) page, and each new `ctx` method on the [Plugin API](plugin-api.md) page.

### New inline syntax

To add new inline syntax:

1. Add its first character to `specialFor` in `parse/inline-scan.ts`, so that the scanner stops at that character.
2. Handle the character in `Inline.collect` or `Inline.#rare` in `parse/inline.ts`. Put the code for the syntax in a module in `syntax/`.
3. Add a [node type](#new-node-type).

### New block syntax

To add new block syntax:

1. Start the block in `Blocks.#leafStart` or `Blocks.#openBlocks` in `parse/block.ts`. Put the code for the syntax in a module in `syntax/`. Add its first character to `BLOCK_START` in `parse/block-continue.ts`, so that `skipLines` stops there.
2. Continue the block on the next lines in `continueContainers` in `parse/block-continue.ts`.
3. Turn the block into a node in `blockNode` in `tree/build.ts`, and add what's in the block in `buildBlocks`.
4. Add a [node type](#new-node-type).

### New node type

To add a new node type:

1. Add the kind to `common/kinds.ts`. If the block parser makes it, also add it to `BlockKind`. Check the helpers in that file too, such as `phrasingKind`, or `normalize` may drop the new node.
2. Add the node type to each output:
   - **HTML:** `render/tree.ts`, and `render/blocks.ts` or `render/inline.ts`, where an unknown kind renders as a footnote reference
   - **mdast and hast:** `tree/mdast.ts` and `tree/to-hast.ts`. If the node has text of its own, also `textContent` in `tree/mdast.ts`.
   - **Markdown:** `markdown/writer.ts`, `markdown/spacing.ts`, `markdown/normalize.ts` and `markdown/escape.ts`
3. For plugins, add the node type to `tree/plugin.ts`, `tree/mdast-insert.ts` and `tree/set-field.ts`. If it has a field with a new name, also add the name to `FIELDS` in `tree/visit.ts`. If it can be inside a paragraph, heading or table, check `inTextKind` in that file.
4. Describe what the node stores in the table in `tree/arena.ts`.

`pnpm typecheck` finds each `switch` that must handle every kind but leaves out the new one. It doesn't find the other places, such as the helpers in `common/kinds.ts`, `#exit` in `render/tree.ts` and the `markdown/` files next to `writer.ts`, so check those yourself.
