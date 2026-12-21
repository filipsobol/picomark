# Why picomark is fast

picomark is plain TypeScript, with no native code or WebAssembly. It's still much faster than most JavaScript parsers, mainly because it's designed to avoid unnecessary work. The [benchmarks](benchmarks.md) compare it with other libraries.

- **No tree when it isn't needed.** Without plugins, `markdownToHtml` writes the HTML while it parses. It doesn't first build a [syntax tree](architecture.md#markdown-to-html-the-fast-path) and then turn it into HTML.
- **Few objects.** picomark stores [blocks](architecture-parser.md#how-blocks-are-stored) and [tree nodes](architecture-tree.md#the-arena) as numbers in large arrays, not as one object each. This leaves little work for the garbage collector.
- **Plugins only pay for what they use.** With `markdownToHtml`, picomark doesn't parse the text inside blocks unless a plugin [visits or reads it](architecture-tree.md#pending-nodes). For example, a plugin that only changes headings doesn't make paragraphs slower.
- **Fast search for plain text.** The parser skips over plain text with `indexOf` and regular expressions. They run in native code, so they're fast from the first call, unlike a loop in JavaScript.
- **Linear time.** The time a conversion takes depends on how long the input is, not on what's in it, [even if the input is hostile](security.md#untrusted-input).
- **Small entry points.** `/lite` and `/html/lite` [leave out the code for plugins](architecture-packages.md#entry-points), so they load faster and make bundles smaller.

## Getting the most out of it

- Use `@picomark/node` on servers and `@picomark/browser` in browsers. The first is built for speed, and the second for small bundles.
- Import from `/lite` if you don't use document plugins.
- Turn off [`position`](options.md) if you don't need the source positions of nodes.

To work on the speed of picomark itself, see [performance work](development.md#performance-work).
