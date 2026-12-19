<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# picomark

A fast Markdown processor for JavaScript. Turn Markdown into HTML, customize it with plugins, or convert HTML back to Markdown.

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

picomark is new, and its API may still change before 1.0. It doesn't sanitize HTML: [sanitize the output](#security) before showing Markdown you don't trust.

## Why picomark?

- **Fast and lean:** in our [benchmarks](https://picomark.dev/docs/benchmarks), 2–9× faster than other JavaScript Markdown libraries in static site builds and on servers, and ~28× to ~70× faster than unified, with ~3× less peak memory.
- **Follows the specs:** passes every CommonMark 0.31.2 and GFM 0.29 spec test.
- **Pure TypeScript, small in browsers:** no native binaries or WebAssembly, so it runs in Node.js and browsers. In browsers, ~15 kB (minified and gzipped) for Markdown to HTML with `/lite` and ~27 kB with document plugins, with no third-party dependencies in `@picomark/browser` (and only `parse5` in `@picomark/node`).
- **Works both ways:** Markdown to HTML, syntax trees or cleaned-up Markdown, and HTML or live DOM nodes to Markdown.
- **Hardened against pathological input:** linear-time parsing, no stack overflows on deeply nested Markdown, output and depth limits, fuzz-tested and mutation-tested.
- **Easy to adopt:** [move from unified](#coming-from-unified) in two steps, starting with only the parser.

## Usage

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';

markdownToHtml('# Hello world', { plugins: [headingIds()] });
// '<h1 id="hello-world">Hello world</h1>\n'
```

```ts
import { htmlToMarkdown } from '@picomark/node/html';

htmlToMarkdown('<h1>Hello</h1><p>Some <em>text</em>.</p>');
// '# Hello\n\nSome *text*.\n'
```

See [getting started](https://picomark.dev/docs/getting-started) for which package and entry point to import, and for frontmatter and Markdown formatting. All settings are in [options](https://picomark.dev/docs/options), and you can try them in the [playground](https://picomark.dev/playground).

## Coming from unified?

Moving from remark and rehype takes two steps:

1. **Replace only the parser** with the one from `compat`, and keep your pipeline and plugins. In our benchmarks, that made Markdown processing ~6× faster in static site builds and ~9× on a server.
2. **Replace the whole pipeline** with picomark's functions and plugins. This is where you get the best results: ~28× faster in static site builds and ~70× on a server, with ~3× less peak memory.

See the [migration guide](https://picomark.dev/docs/migrating) and the [differences from unified](https://picomark.dev/docs/compatibility).

## Performance

![Static site build: Node.js docs (ms, lower is better): md4x (Zig) 25, Sätteri (Rust) 40, picomark lite 58, picomark 60, tanstack-markdown 153, markdown-exit 165, markdown-it 216, marked 264, unified + picomark 306, comark 334, unified 1980](https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/benchmarks/static-build-node.svg)

How many times faster picomark's `markdownToHtml` is, on average over the Node.js docs and the READMEs of popular npm packages:

| Compared with | Static site build | Long-running server |
| --- | ---: | ---: |
| tanstack-markdown | ~2.3× | ~4× |
| markdown-exit | ~2.8× | ~3.7× |
| markdown-it | ~3.6× | ~5.6× |
| marked | ~4.1× | ~6× |
| comark | ~5.5× | ~8.7× |
| unified | ~28× | ~70× |

The native libraries, Sätteri (Rust) and md4x (Zig), are faster than picomark in both. tanstack-markdown supports only part of CommonMark and GFM, by design, and has a smaller bundle (~7 kB gzipped).

- **Markdown → Markdown:** `markdownToMarkdown` is ~26× faster than unified.
- **HTML → Markdown:** `htmlToMarkdown` is ~7× faster than unified, and ~2.7× faster than turndown (measured without turndown's GFM plugin).
- **Streaming AI chat:** after the first message, re-rendering a growing answer is ~2.7× faster than with the next fastest JavaScript library, and ~33× faster than with unified.

These numbers are for Markdown processing only, not whole site builds. See the [benchmarks](https://picomark.dev/docs/benchmarks) for all results, memory numbers and bundle sizes.

## Security

**picomark doesn't sanitize HTML.** Raw HTML and `javascript:` links pass through, as the CommonMark spec allows. Sanitize the output before showing Markdown that someone else wrote, for example with [DOMPurify](https://github.com/cure53/DOMPurify):

```ts
import { markdownToHtml } from '@picomark/browser';
import DOMPurify from 'dompurify';

element.innerHTML = DOMPurify.sanitize(markdownToHtml(markdown));
```

**Built-in DoS hardening:** picomark is designed for linear-time execution, handles deeply nested Markdown without stack overflows, enforces output, HTML-depth and plugin budgets (throwing a `RangeError` if exceeded), and is fuzz-tested and mutation-tested.

Even so, no parser can guarantee that pathological input will never cause issues. For untrusted input, apply defense in depth: limit the input size, convert it in a separate process or worker with time and memory limits, and catch errors.

See [security and limits](https://picomark.dev/docs/security), and [how to report a vulnerability](https://github.com/filipsobol/picomark/blob/main/SECURITY.md).

## More

- [Getting started](https://picomark.dev/docs/getting-started)
- [Options](https://picomark.dev/docs/options)
- [Benchmarks](https://picomark.dev/docs/benchmarks)
- [First-party plugins](https://picomark.dev/docs/plugins)
- [Plugins and syntax trees](https://picomark.dev/docs/writing-plugins)
- [Migrating from unified](https://picomark.dev/docs/migrating)
- [Differences from unified](https://picomark.dev/docs/compatibility)
- [Security and limits](https://picomark.dev/docs/security)
- [Trusted Types](https://picomark.dev/docs/trusted-types)
- [How picomark stays fast](https://picomark.dev/docs/performance)
- [Development guide](https://picomark.dev/docs/development)

## License

MIT. Packages that contain code derived from other projects credit them in their own `LICENSE` file. Test and benchmark fixtures have their own licenses, listed next to them in `packages/tests/fixtures` and `bench/fixtures`.
