<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# picomark

A fast Markdown parser for JavaScript. Turn Markdown into HTML, customize it with plugins, or convert HTML back to Markdown.

It follows the CommonMark and GFM specs, and it's all TypeScript, with no native binaries or WebAssembly. Runs in Node.js 22.12+ and modern browsers (ESM only).

```sh
npm install @picomark/node
# or, for browsers:
npm install @picomark/browser
```

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

picomark doesn't sanitize HTML. [Sanitize the output](#security) before showing Markdown you don't trust.

## Why picomark?

- **Fast and lean:** in our [benchmarks](https://github.com/filipsobol/picomark/blob/main/docs/benchmarks.md), 2–6× faster than other JavaScript parsers, 20–70× faster than unified with ~3× less peak memory, and close to native Rust once warmed up.
- **Follows the specs:** passes every CommonMark 0.31.2 and GFM 0.29 spec test.
- **Pure TypeScript, small in browsers:** no native binaries or WebAssembly, so it runs in Node.js and browsers. In browsers, ~16 kB (minified and gzipped) for Markdown to HTML with `/lite` and ~28 kB with document plugins, with no third-party dependencies in `@picomark/browser` (and only `entities` and `parse5` in `@picomark/node`).
- **Works both ways:** Markdown to HTML, syntax trees or cleaned-up Markdown, and HTML or live DOM nodes to Markdown.
- **Hardened against pathological input:** linear-time parsing, no stack overflows on deeply nested Markdown, output and depth limits, fuzz-tested and mutation-tested.
- **Easy to adopt:** [move from unified](#coming-from-unified) in two steps, starting with only the parser.

## Which import do I need?

**1. Pick a package.** Both have the same functions.

| Package | Use it in | Good to know |
| --- | --- | --- |
| `@picomark/node` | Servers, build tools, scripts and Web Workers | Includes its own HTML parser |
| `@picomark/browser` | Web pages | Smaller, as it uses the browser's HTML parser. Needs a DOM. Supports [Trusted Types](https://github.com/filipsobol/picomark/blob/main/docs/trusted-types.md). |

**2. Pick an entry point.** Add it to the package name, as in `@picomark/node/lite`.

| You want to | Entry point | [Document plugins](https://github.com/filipsobol/picomark/blob/main/docs/plugins.md#document-plugins) | [Syntax plugins](https://github.com/filipsobol/picomark/blob/main/docs/plugins.md#syntax-plugins) | Size (node) | Size (browser) |
| --- | --- | :---: | :---: | ---: | ---: |
| Turn Markdown into HTML | `/lite` | ❌ | ✅ | ~29 kB | ~16 kB |
| Turn Markdown into HTML, Markdown or syntax trees | none | ✅ | ✅ | ~42 kB | ~28 kB |
| Turn HTML into Markdown | `/html/lite` | ❌ | ✅ | ~64 kB | ~22 kB |
| Turn HTML into Markdown or a syntax tree | `/html` | ✅ | ✅ | ~71 kB | ~28 kB |
| Speed up an existing [unified pipeline](#coming-from-unified) | `/compat` | ✅ | ✅ | — | — |

- **Document plugins** change the parsed document, for example to add heading ids or a table of contents.
- **Syntax plugins** add new Markdown syntax, such as math and callouts.

Not sure? Start with `/lite`, and switch when you need document plugins or syntax trees. The output is the same.

Sizes are minified and gzipped, for a bundle that uses only `markdownToHtml` or `htmlToMarkdown`, without plugins.

## Usage

### Plugins

A document plugin visits Markdown nodes by type and changes them through `ctx`:

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

const headingIds: Plugin = {
	name: 'heading-ids',
	heading(node, ctx) {
		ctx.setAttribute(node, 'id', ctx.textContent(node).toLowerCase().replaceAll(' ', '-'));
	},
};

markdownToHtml('# Hello world', { plugins: [headingIds] });
// '<h1 id="hello-world">Hello world</h1>\n'
```

[First-party plugins](https://github.com/filipsobol/picomark/blob/main/docs/plugins.md) cover common needs such as heading ids, a table of contents, code highlighting, math and callouts. The [plugin guide](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md) has the full API and more examples. It also covers `markdownToMdast` and `markdownToHast`, which return standard syntax trees.

### Frontmatter

`frontmatter` returns the raw YAML or TOML, so you can parse it with the library you prefer:

```ts
import { frontmatter } from '@picomark/node';

frontmatter('---\ntitle: Hello\n---\n# Hello'); // { kind: 'yaml', value: 'title: Hello' }
```

### Markdown → Markdown

`markdownToMarkdown` formats Markdown, or writes it back after plugins changed it. You can choose the [formatting](#options):

```ts
import { markdownToMarkdown } from '@picomark/node';

markdownToMarkdown('* a\n\n*b*', { bullet: '-', emphasis: '_' }); // '- a\n\n_b_\n'
```

### HTML → Markdown

`htmlToMarkdown` takes the same formatting options and plugins:

```ts
import { htmlToMarkdown } from '@picomark/node/html';

htmlToMarkdown('<h1>Hello</h1><p>Some <em>text</em> and <a href="https://example.com">a link</a>.</p>');
// '# Hello\n\nSome *text* and [a link](https://example.com).\n'
```

In browsers, it also takes DOM nodes:

```ts
import { htmlToMarkdown } from '@picomark/browser/html';

htmlToMarkdown(document.querySelector('article')!);
```

It converts semantic HTML to clean CommonMark/GFM and drops layout and styling that Markdown can't express (similar to `rehype-remark`).

## Options

Pass options as the second argument: `markdownToHtml(markdown, { gfm: false })`.

| Option | Default | What it does | Works in |
| --- | --- | --- | --- |
| `gfm` | `true` | GitHub Flavored Markdown: tables, task lists, strikethrough, literal autolinks (bare URLs and `www.`) and footnotes | `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast` |
| `frontmatter` | `true` | Recognizes YAML (`---`) and TOML (`+++`) frontmatter. `markdownToHtml` leaves it out of the HTML. | `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast` |
| `plugins` | none | [Document plugins](#plugins) to run, in order | Everything except `lite`, `html/lite` and `frontmatter()` |
| `syntax` | none | Extra Markdown syntax to turn on | Everything except `htmlToMdast` and `frontmatter()` |
| `tagFilter` | `false` | GFM's tag filter: escapes `<script>`, `<style>`, `<iframe>` and a few other raw HTML tags. It isn't a sanitizer. | `markdownToHtml` |
| `position` | `true` | Adds source positions to nodes. Turn it off for more speed. | `markdownToMdast`, `markdownToHast`, and `htmlToMdast` and `htmlToMarkdown` from `@picomark/node/html` |

For plain CommonMark, pass `{ gfm: false, frontmatter: false }`.

`markdownToMarkdown` and `htmlToMarkdown` also take formatting options, with the same names and defaults as in `remark-stringify` and `remark-gfm`:

<details><summary>Formatting options</summary>

| Option | Default | What it does |
| --- | --- | --- |
| `bullet` | `'*'` | Marker of bullet lists: `'*'`, `'+'` or `'-'` |
| `bulletOther` | `'-'`, or `'*'` if `bullet` isn't `'*'` | Marker of a bullet list right after another one |
| `bulletOrdered` | `'.'` | Marker after list numbers: `'.'` or `')'` |
| `incrementListMarker` | `true` | Counts list numbers up. `false` repeats the first number. |
| `listItemIndent` | `'one'` | Indentation of list items: `'one'` space, a `'tab'` stop, or `'mixed'` (a tab stop only in loose lists and spread items) |
| `emphasis` | `'*'` | Marker of emphasis: `'*'` or `'_'` |
| `strong` | `'*'` | Marker of strong text: `'*'` or `'_'` |
| `fence` | `` '`' `` | Marker of code fences: `` '`' `` or `'~'` |
| `rule` | `'*'` | Marker of thematic breaks: `'*'`, `'-'` or `'_'` |
| `quote` | `'"'` | Quotes around link titles: `'"'` or `"'"` |
| `setext` | `false` | Underlines headings 1 and 2 instead of using `#` |
| `closeAtx` | `false` | Adds closing `#`s to headings |
| `resourceLink` | `false` | Always writes `[text](url)`, never `<url>` |
| `tightDefinitions` | `false` | No blank lines between link definitions |
| `firstLineBlank` | `false` | Starts footnote content on its own line |
| `tableCellPadding` | `true` | Spaces between pipes and cell content |
| `tablePipeAlign` | `true` | Lines up the pipes of tables |
| `stringLength` | `value => value.length` | Measures text to line up pipes, for example for wide characters |

</details>

## Coming from unified?

Moving from remark and rehype takes two steps:

1. **Replace only the parser** with the one from `compat`, and keep your pipeline and plugins. In our benchmarks, that made Markdown processing 6–9× faster.
2. **Replace the whole pipeline** with picomark's functions and plugins. This is where you get the best results: Markdown processing was 20–70× faster, with ~3× less peak memory.

The plugins you keep take as long as before.

The first step is there to make migrating easier, not as the place to stay. See the [migration guide](https://github.com/filipsobol/picomark/blob/main/docs/migrating.md) and the [differences from unified](https://github.com/filipsobol/picomark/blob/main/docs/compatibility.md).

## Performance

![Static site build: Node.js docs (ms, lower is better): Sätteri (Rust) 40, picomark lite 65, picomark 67, tanstack-markdown* 154, markdown-exit 170, markdown-it 221, marked 271, unified + picomark 319, comark 340, unified 2072](https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/benchmarks/static-build-node.svg)

How many times faster picomark's `markdownToHtml` is across real-world Markdown corpora (Node.js docs and npm READMEs), both in a warm process and in a one-off run from a fresh process (import included):

| Compared with | Warm (steady state) | One-off (incl. import) |
| --- | ---: | ---: |
| markdown-exit | ~3.5–4× | ~2.5× |
| TanStack Markdown\* | ~4× | ~2× |
| markdown-it | ~5.5× | ~3× |
| marked | ~6× | ~3.5–4× |
| unified | ~70× | ~20–30× |

\* TanStack Markdown implements a smaller subset of CommonMark and GFM by design, and ships a smaller bundle (~7 kB gzipped).

- **Markdown → HTML:** `markdownToHtml` is 2–6× faster than other JavaScript parsers and 20–70× faster than unified, as in the table above.
- **Markdown → Markdown:** `markdownToMarkdown` is 25–30× faster than unified.
- **HTML → Markdown:** `htmlToMarkdown` is 5–10× faster than unified, and 1.5–4× faster than turndown (measured without turndown's GFM plugin).
- **Streaming AI chat:** ~2.5–4× faster than other JavaScript parsers (and ~30× faster than unified) when re-rendering a growing answer in our synthetic chat benchmark.

These numbers are for Markdown processing only, not whole site builds. See the [benchmarks](https://github.com/filipsobol/picomark/blob/main/docs/benchmarks.md) for all results, memory numbers and bundle sizes.

## Security

**picomark doesn't sanitize HTML.** Raw HTML and `javascript:` links pass through, as the CommonMark spec allows. Sanitize the output before showing Markdown that someone else wrote, for example with [DOMPurify](https://github.com/cure53/DOMPurify):

```ts
import { markdownToHtml } from '@picomark/browser';
import DOMPurify from 'dompurify';

element.innerHTML = DOMPurify.sanitize(markdownToHtml(markdown));
```

**Built-in DoS hardening:** picomark is designed for linear-time execution, handles deeply nested Markdown without stack overflows, enforces output, HTML-depth and plugin budgets (throwing a `RangeError` if exceeded), and is fuzz-tested and mutation-tested.

Even so, no parser can guarantee that pathological input will never cause issues. For untrusted input, apply defense in depth: limit the input size, convert it in a separate process or worker with time and memory limits, and catch errors.

See [security and limits](https://github.com/filipsobol/picomark/blob/main/docs/security.md), and [how to report a vulnerability](https://github.com/filipsobol/picomark/blob/main/SECURITY.md).

## Good to know

- picomark is new, and its API may still change before 1.0.
- Everything is synchronous.
- The `plugins` option takes picomark plugins, not remark or rehype plugins.
- Your own plugins can change the parsed document, but can't add new Markdown syntax.
- CJK-friendly emphasis and a streaming API aren't supported yet, but are planned for later releases. MDX isn't supported.

## More

- [Benchmarks](https://github.com/filipsobol/picomark/blob/main/docs/benchmarks.md)
- [First-party plugins](https://github.com/filipsobol/picomark/blob/main/docs/plugins.md)
- [Plugins and syntax trees](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md)
- [Migrating from unified](https://github.com/filipsobol/picomark/blob/main/docs/migrating.md)
- [Differences from unified](https://github.com/filipsobol/picomark/blob/main/docs/compatibility.md)
- [Security and limits](https://github.com/filipsobol/picomark/blob/main/docs/security.md)
- [Trusted Types](https://github.com/filipsobol/picomark/blob/main/docs/trusted-types.md)
- [How picomark stays fast](https://github.com/filipsobol/picomark/blob/main/docs/performance.md)
- [Development guide](https://github.com/filipsobol/picomark/blob/main/docs/development.md)

## License

MIT. Packages that contain code derived from other projects credit them in their own `LICENSE` file. Test and benchmark fixtures have their own licenses, listed next to them in `packages/tests/fixtures` and `bench/fixtures`.
