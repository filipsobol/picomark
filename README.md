<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# picomark

picomark is a fast and safe Markdown processor for JavaScript. Turn Markdown into HTML that's safe by default, customize it with plugins, or convert HTML back to Markdown.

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

picomark is new, and its API may still change before 1.0.

**[Read the docs](https://picomark.dev)** or **[try it in the playground](https://picomark.dev/playground)**.

## Why picomark?

- **[Fast](https://picomark.dev/docs/benchmarks):** 2–9× faster than other JavaScript Markdown libraries in static site builds and on servers, and over 20× faster than unified (over 60× on servers).
- **[Safe by default](https://picomark.dev/docs/security):** raw HTML shows as text and unsafe links are blocked. Built and tested to stay fast on huge or malicious documents, and limits how much output they can produce.
- **[Follows the specs](https://picomark.dev/docs/compatibility):** passes every CommonMark and GFM spec test.
- **[Small](https://picomark.dev/docs/getting-started#which-import-should-i-use):** ~15 kB in browsers (minified and gzipped), or ~27 kB with document plugins. No native binaries or WebAssembly.
- **[Extensible](https://picomark.dev/docs/plugins):** ready-made plugins for heading IDs, code highlighting, alerts, math and more, and a [plugin API](https://picomark.dev/docs/plugin-api) to write your own.
- **[Works both ways](https://picomark.dev/docs/getting-started#html--markdown):** Markdown to HTML, syntax trees or formatted Markdown, and HTML to Markdown.
- **[Easy to adopt](https://picomark.dev/docs/migrating):** move from unified in two steps, starting with only the parser.

## Performance

picomark is fast because it's [designed to do no unnecessary work](https://picomark.dev/docs/performance). Without plugins, for example, it writes HTML straight from the parser instead of building a syntax tree first. The chart shows the result: how long each library takes to load and render all of the Node.js docs. The [benchmarks](https://picomark.dev/docs/benchmarks) also cover servers, memory and bundle size.

![Static site build: Node.js docs (ms, lower is better): md4x (Zig) 25, Sätteri (Rust) 31, picomark lite 56, picomark 58, tanstack-markdown 152, markdown-exit 168, markdown-it 217, marked 265, unified + picomark 292, comark 342, unified 2030](https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/benchmarks/static-build-node.svg)

## License

[MIT](LICENSE). Packages with code derived from other projects credit them in their own `LICENSE` file. Test and benchmark fixtures have their own licenses, next to the files.
