# Packages, limits and tests

This page explains how the code is split up, what keeps hostile input in check, and which tests prove what.

## Packages

`@picomark/core` has the parsers, the tree and the writers, and no dependencies. It can't do two things on its own, because the best way to do them depends on where picomark runs:

- **Decode named character references.** There are over two thousand of them. `@picomark/node` keeps them in a packed table. It unpacks the names that start with a letter only when a document uses one of them. That table would be a large part of a browser bundle, so `@picomark/browser` asks the browser's HTML parser instead.
- **Parse HTML.** Browsers already have an HTML parser. Node.js needs `parse5`.

Each package passes its own code for these two things into core: a function that decodes one name, and for HTML input, a function that fills a `Hast`.

Document plugins import only types from core, so the same plugin works with both packages. The two syntax plugins also import code from `@picomark/core/internal`. That code can change in any release, so only picomark's own packages may use it.

## Entry points

`@picomark/node` and `@picomark/browser` have the same entry points, so that users only load what they need:

| Entry point | What it has | What it leaves out |
| --- | --- | --- |
| `.` | Everything for Markdown input | The HTML parser and converter |
| `/lite` | `markdownToHtml` without document plugins | The tree, the plugin code and the Markdown writer |
| `/html` | `htmlToMarkdown`, `htmlToMdast` | The Markdown block parser |
| `/html/lite` | `htmlToMarkdown` without document plugins | The Markdown block parser and the plugin code |
| `/compat` | The parser for unified | The HTML renderer and the Markdown writer |

A single import can easily bring back code that an entry point leaves out. `packages/tests/node/entries.test.ts` builds the packages and checks these rules:

- Only `@picomark/node/html` and `@picomark/node/html/lite` may import `parse5`. Only `@picomark/node` may load the table of character references.
- Entry points for Markdown must never load the HTML converter.
- The `/lite` entry points must never load the tree, the plugin code or the Markdown writer.
- Bundles of `/html/lite` must never contain the plugin code or the Markdown parser.
- Bundles of `/compat` must never contain the HTML renderer or the Markdown writer.
- Code at the top level of a module in core must not have side effects, or bundlers would have to keep it.

Some rules say "bundles", because Node.js does load some unused code there. Core is built into only a few files, as each file that Node.js loads adds to the startup time. A bundler then drops the functions that an app doesn't use.

Bundlers are also the reason for some code that looks odd at first. Methods that only some entry points need are separate functions, because a bundler can drop an unused function, but not an unused method.

## Limits

Some Markdown produces far more output than it has characters. For example, a definition with a long URL can be used a thousand times, and one wide table header makes every short row just as wide. `Budget` (`common/budget.ts`) stops this. Each call gets its own budget, which works in two ways:

- **Spending:** nodes and parsed HTML elements cost something, and so do their strings. When the budget runs out, picomark throws a `RangeError`.
- **Measuring:** writers compare the length of their output with the size of the input, again and again while they write. A single check at the end would be too late, because the memory is already used by then.

Both depend on the size of the input, so ordinary documents of any length fit. Content that plugins add counts as input too, so a plugin that inserts a large table of contents doesn't run into a limit. A separate limit stops plugins from reading too much of the tree. The [What must stay true](architecture-tree.md#what-must-stay-true) section of the tree page explains it.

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
| Does every input take linear time and stay within the limits? | `node/pathological.test.ts` |
| Does each entry point load only what it should? | `node/entries.test.ts` |
| Does it work in real browsers? | `browser/` |
| What did nobody think of? | `fuzz/fuzz.ts` makes random documents, and checks rules that must always hold |

Some things about these tests are unusual:

- **Differences from remark are tested too.** Each one is in a named list, such as `REMARK_DIFFERENCES`. The test fails if picomark's output is no longer different, so the lists can't go out of date.
- **Linear time is tested by comparing run times,** not with a time limit. An input that's four times as long may take about four times as long, on any computer.
- **The fuzzers are tested as well.** `node/fuzz-calibration.test.ts` feeds their checks wrong results, which the checks must reject. Otherwise, a broken fuzzer would look like a clean result.

The [Building and testing](development.md#building-and-testing) section of the development guide lists the commands.
