<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# picomark

picomark is a fast Markdown processor for JavaScript. Turn Markdown into HTML, customize it with plugins, or convert HTML back to Markdown.

It's written in TypeScript, and runs in Node.js 22.12+ and modern browsers (ESM only).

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

picomark is new, and its API may still change before 1.0. It doesn't sanitize HTML, so [sanitize the output](https://picomark.dev/docs/security#sanitizing) before showing Markdown you don't trust.

**[Read the docs](https://picomark.dev)** or **[try it in the playground](https://picomark.dev/playground)**.

## Why picomark?

- **[Fast](https://picomark.dev/docs/benchmarks):** 2–9× faster than other JavaScript Markdown libraries in static site builds and on servers, and ~28× to ~70× faster than unified.
- **[Follows the specs](https://picomark.dev/docs/compatibility):** passes every CommonMark and GFM spec test.
- **[Small](https://picomark.dev/docs/getting-started#which-import-should-i-use):** ~15 kB in browsers (minified and gzipped), or ~27 kB with document plugins. No native binaries or WebAssembly.
- **[Extensible](https://picomark.dev/docs/plugins):** ready-made plugins for heading IDs, code highlighting, alerts, math and more, and a [plugin API](https://picomark.dev/docs/plugin-api) to write your own.
- **[Works both ways](https://picomark.dev/docs/getting-started#html--markdown):** Markdown to HTML, syntax trees or formatted Markdown, and HTML to Markdown.
- **[Hardened](https://picomark.dev/docs/security):** built and tested to stay fast on huge, deeply nested or malicious documents, and limits how much output they can produce.
- **[Easy to adopt](https://picomark.dev/docs/migrating):** move from unified in two steps, starting with only the parser.

## Performance

picomark is fast because it's [designed to do no unnecessary work](https://picomark.dev/docs/performance). Without plugins, for example, it writes HTML straight from the parser instead of building a syntax tree first. The chart shows the result: how long each library takes to load and render all of the Node.js docs. The [benchmarks](https://picomark.dev/docs/benchmarks) also cover servers, memory and bundle size.

![Static site build: Node.js docs (ms, lower is better): md4x (Zig) 25, Sätteri (Rust) 40, picomark lite 58, picomark 60, tanstack-markdown 153, markdown-exit 165, markdown-it 216, marked 264, unified + picomark 306, comark 334, unified 1980](https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/benchmarks/static-build-node.svg)

## License

[MIT](LICENSE). Packages with code derived from other projects credit them in their own `LICENSE` file. Test and benchmark fixtures have their own licenses, next to the files.
