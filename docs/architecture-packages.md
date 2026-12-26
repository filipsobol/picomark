# Packages, limits and tests

This page explains how the code is split up, how picomark limits hostile input, and what each test file checks.

## Packages

`@picomark/core` has the parsers, the tree and the writers, and no dependencies. It can't do two things on its own, because the best way to do them depends on where picomark runs:

- **Decode named character references.** There are over two thousand of them. `@picomark/node` has a table of all names. That table would be a large part of a browser bundle, so `@picomark/browser` asks the browser's HTML parser instead.
- **Parse HTML.** Browsers already have an HTML parser. Node.js needs `parse5`.

Each package passes its own code for these two things into core: a function that decodes one name, and for HTML input, a function that fills a `Hast`.

Document plugins import only types from core, so the same plugin works with both packages. Syntax plugins also import code from `@picomark/core/internal`. That code can change in any release, so only picomark's own packages may use it.

## Entry points

`@picomark/node` and `@picomark/browser` have the same entry points, so that users only load what they need:

| Entry point | What it has | What it leaves out |
| --- | --- | --- |
| `.` | Everything for Markdown input | The HTML parser and converter |
| `/lite` | `markdownToHtml` without document plugins | The tree, the plugin code and the Markdown writer |
| `/html` | `htmlToMarkdown`, `htmlToMdast` | The Markdown block parser |
| `/html/lite` | `htmlToMarkdown` without document plugins | The Markdown parser and the plugin code |
| `/compat` | The parser for unified | The HTML renderer and the Markdown writer |

A single import can easily bring back code that an entry point leaves out. `packages/tests/node/entries.test.ts` builds the packages and fails when that happens.

For `/html`, `/html/lite` and `/compat`, the last column is only true after bundling. Core is built into only a few files, because each file that Node.js loads adds to the startup time. So in Node.js, these entry points also load some code that they don't use. A bundler removes that code.

Two rules for code in core help bundlers remove unused code:

- Code at the top level of a module must not have side effects. A bundler has to keep code that has them.
- If only some entry points need a method of a class, make it a separate function. A bundler can remove an unused function, but not an unused method.

## Limits

Some Markdown produces far more output than it has characters. For example, a definition with a long URL can be used a thousand times, and one wide table header makes every short row just as wide. `Budget` (`common/budget.ts`) stops this. Each call gets its own budget, which works in two ways:

- **Spending:** each tree node and each parsed HTML element uses up part of the budget, and so do its strings. When the budget runs out, picomark throws a `RangeError`.
- **Measuring:** while writers write, they keep checking that the output isn't too long for the size of the input. If it is, picomark throws a `RangeError` too. A single check at the end would be too late, because the memory is already used by then.

Both limits grow with the size of the input, so long documents fit too. Content that plugins add counts as input too, so a plugin that inserts a large table of contents doesn't run into a limit.

The [Limits](security.md#limits) section of the security page has the numbers.

## Tests

Most tests are in `packages/tests`, because they cover several packages. Plugins have their own tests.

| Question | Where to look in `packages/tests` |
| --- | --- |
| Does picomark follow the specs? | `node/commonmark.test.ts` and `node/gfm.test.ts` run every example of both specs |
| Are the trees the same as remark's? | `node/tree.test.ts` |
| Is the Markdown the same as from `remark-stringify`? | `node/markdown.test.ts` |
| Is HTML converted the same as by `rehype-remark`? | `node/html-markdown.test.ts` |
| Do syntax plugins work the same as remark's? | `node/syntax.test.ts` |
| Do both paths to HTML give the same result? | `node/tree.test.ts`, and the `paths` fuzzer |
| Does remark find links, HTML or structure in the written Markdown that the input didn't have? | The `remark` fuzzer |
| Do HTML and hast stay the same after plugins edit the tree? | The `edits` fuzzer |
| Does hostile input take linear time and stay within the limits? | `node/pathological.test.ts` |
| Does each entry point load only what it should? | `node/entries.test.ts` |
| Does it work in real browsers? | `browser/` |
| Does picomark also work with input that nobody thought of? | `fuzz/fuzz.ts` makes random documents, and checks rules that must always hold |

Some things about these tests are unusual:

- **Differences from remark are tested too.** Each one is in a named list, such as `REMARK_DIFFERENCES`. The test fails if picomark's output is no longer different, so the lists can't go out of date.
- **Linear time is tested by comparing run times,** not with a time limit. An input that's four times as long may take about four times as long, on any computer.
- **The fuzzers are tested as well.** `node/fuzz-calibration.test.ts` gives wrong results to the fuzzers' checks, and the checks must reject them. Otherwise, a broken check would accept everything, and nobody would notice.

The [Building and testing](development.md#building-and-testing) section of the development guide lists the commands.
