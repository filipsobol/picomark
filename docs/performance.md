# Performance architecture

picomark is written in plain TypeScript with no native addons or WebAssembly. It aims to come close to the speed and memory use of native Rust parsers on V8 while staying small in browser bundles.

See [benchmarks.md](benchmarks.md) for current numbers against Sätteri, md4x, markdown-exit, markdown-it, marked, TanStack Markdown, Comark, unified, turndown, and node-html-markdown.

## Design tradeoffs: Node vs. browser

- **`@picomark/node`** optimizes for **speed**. It decodes named character references with its own table, built on first use, and parses HTML in `/html` with `parse5`, which follows the spec. It's for servers and tools.
- **`@picomark/browser`** optimizes for **bundle size**. It leaves HTML parsing to the browser's `DOMParser`, and decoding named character references to a `<template>` element, so it ships with **no third-party dependencies**.

## Why it's fast

### 1. Direct-render fast path
Without plugins, `markdownToHtml()` never builds an AST or allocates node objects. It parses blocks and renders inline content directly to HTML. Even better, `@picomark/node/lite` and `@picomark/browser/lite` omit all tree, visitor, and serializer code for faster module imports and smaller bundles.

### 2. Blocks in typed arrays
The block parser keeps all blocks of a document in one typed array (`packages/core/src/parse/block-data.ts`) instead of one object per block, which means far fewer allocations.

### 3. Linked typed-array arena
When plugins, `markdownToMdast()`, `markdownToHast()`, `markdownToMarkdown()`, or `htmlToMarkdown()` are used, nodes live in a linked typed-array arena (`packages/core/src/tree/arena.ts`) instead of thousands of JS heap objects. Visitors receive lightweight read-only `NodeView` wrappers; plain mdast/hast objects are materialized only when `markdownToMdast()`, `markdownToHast()`, or `@picomark/node/compat` explicitly asks for them.

### 4. Linear-time, non-recursive engines
Markdown nesting is unbounded, so the block parser, inline scanner, arena walker, and Markdown writer all use explicit stacks rather than JS recursion. The writer recurses only for inline spans and links, at most four levels. HTML nesting is bounded at 512 levels.

### 5. Lazy inline parsing for plugins
When `markdownToHtml()` runs with plugins, inline content inside paragraphs, headings and tables stays unparsed until a plugin actually visits or inspects it. A plugin that only touches headings or code blocks skips building inline trees for every paragraph and table in the document.

### 6. Native V8 string scanning
Hot paths operate directly on JavaScript strings (no UTF-8 `Uint8Array` round-trip) and skip plain text runs using native `indexOf`, sticky regexes, and character lookup tables. Native C++ scans run at full speed from the very first call, keeping cold starts and short builds fast before the JIT warms up.

For contributor guidelines and profiling rules, see [Performance work](development.md#performance-work).
