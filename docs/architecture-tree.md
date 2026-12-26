# The tree and plugins

This page explains how nodes are stored between parsing and writing, and how plugins read and change them.

## The arena

In programming, an _arena_ is one large block of memory that holds many small items, instead of creating each item on its own. `Tree` (`tree/arena.ts`) is such an arena: it holds a whole document in one typed array. A node is a number: the index of its part of the array. That part holds the node's kind, parent, first child, next sibling and source positions. Strings, such as text and URLs, are in ordinary arrays, at the same index. A table at the top of `tree/arena.ts` lists what each kind of node stores. For `# Hi *you*` followed by the paragraph `Bye`, the tree looks like this:

![A tree of seven numbered nodes, and the array that holds them. Node 2, the heading, stores its kind, its parent 1, its first child 3 and its next sibling 6.](public/architecture/arena.svg)

With one object per node, a large document would create a lot of work for the garbage collector. The arena leaves almost none. The price is that code reads `tree.kind(n)` instead of `node.type`.

- **Node 0 means "no node",** so `if (tree.next(n))` works as expected.
- **Kinds are numbers,** listed in `common/kinds.ts`. Their order matters. For example, `phrasingKind` checks for a range of kinds. Look at these helpers before you add a kind.
- **The next call reuses the array,** so a tree is empty once it's written.

A `Document` (`tree/build.ts`) is the tree together with the data that belongs to it, such as its definitions and footnotes by label.

## Pending nodes

Most plugins only care about a few kinds of nodes. Building all the text of a document for a plugin that only reads headings would be slow.

So with `markdownToHtml`, paragraphs, headings and tables start out _pending_. A pending node exists, but its children don't yet. It only remembers which block its text is in. When the children are built depends on the plugins:

- **A plugin has a visitor for a node inside text,** such as `text`, `link` or `tableCell`. Then picomark builds all pending nodes before any plugin code runs.
- **A plugin reads a pending node,** for example with `ctx.textContent(heading)` or `heading.children`. Then picomark builds only that node.
- **Nothing asks for the node.** Then it stays pending, and the fast path's renderer writes its HTML.

The fast path's renderer only knows the definitions that the parser found. If a plugin adds, changes or removes a definition, the renderer would write links with the old URLs. So the edit must mark the document as `stale`. Everything that reads the definitions of a document calls `refreshDefinitions` (`tree/mdast.ts`) first. If the document is stale, it builds all pending nodes and collects the definitions again.

The other outputs always build the whole tree, because they can't write pending nodes.

## How plugins run

`runPlugins` in `tree/visit.ts` creates a `Walk`, which lives as long as the plugins run:

1. The `before` hook of every plugin runs.
2. The walk visits each node in document order, and calls the visitors of all plugins for that node.
3. If plugins inserted nodes, another pass visits only the new nodes. Passes repeat until one inserts nothing.
4. The `after` hook of every plugin runs.

New nodes wait for the next pass. Otherwise, a plugin that adds a link after each link would never reach the end of the document. If a plugin never stops inserting, it gets an error that names the plugin.

### Views

Plugins never get a node number. They get a `View`: a small object that reads its fields from the tree when they're accessed. Plugins can't change a view. All edits must go through `ctx`, because only then can picomark keep definitions and limits correct. `Walk.check` rejects views of removed nodes, and views used after the plugins have finished.

### Edits

- `tree/mdast-insert.ts` turns content that a plugin inserts into nodes. Plugins can pass anything, so this file also checks the content. A `raw` node is stored as an `html` node with the `TRUSTED` flag, because most code treats both the same. Only the output and plugins need the difference. For plugins, `viewKind` (`tree/mdast.ts`) returns `raw` for these nodes.
- `tree/set-field.ts` handles `ctx.set`. It lists which fields can be set on which nodes.
- `tree/plugin.ts` has the public types, and no code.

## What must stay true

- **Every read by a plugin counts.** For example, a plugin that reads the text of each of a thousand nested nodes would take quadratic time. `Walk.read` counts what plugins read, and throws an error when it's far more than the document has. A new `ctx` method that reads the tree must count what it reads too, or cache its result.
- **Every edit counts what it adds.** The [budget](architecture-packages.md#limits) grows with content from plugins. If an edit doesn't count what it adds, a valid document could go over the limit.
- **Strings are copied before they leave picomark.** JavaScript engines can store a short part of a long string as a reference to the whole string. If an app kept one link title, the whole document would then stay in memory. `own` (`tree/mdast.ts`) makes a real copy.
- **`/html/lite` doesn't include the plugin code.** Nothing that `/html/lite` uses may import `tree/visit.ts`.
- **`/html` doesn't include the Markdown block parser.** `/html` runs plugins with the same walk, so `tree/visit.ts` can't import that parser. That's why a document with pending nodes carries the function that builds them.
