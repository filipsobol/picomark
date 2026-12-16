# Benchmarks

> AMD Ryzen 7 9800X3D 8-Core Processor (8 cores, 16 threads), Linux, Node.js v26.13.0, 2026-12-16, median of 10 runs, 20 for cold start, 4 for the plugin, Markdown → Markdown and HTML → Markdown inputs. Absolute numbers vary by machine, so compare ratios. Methodology and setup: [bench/README.md](../bench/README.md).

## Highlights

- **Static site build:** picomark renders the Node.js docs and the npm READMEs in **60 and 53 ms**, import included: 2.0–2.6× faster than tanstack-markdown\*, 3.5–3.6× faster than markdown-it, 3.7–4.4× faster than marked and 22–33× faster than unified. Of the native libraries, md4x (Zig)‡ takes 25 and 17 ms and Sätteri (Rust) 40 and 31 ms.
- **Long-running server:** **23 and 15 ms** per pass: 3.5–3.8× faster than markdown-exit and 3.8–4.3× faster than tanstack-markdown\*, the fastest other JavaScript libraries on each corpus. Sätteri (Rust) is 4% faster on the Node.js docs and 15% on the npm READMEs (22 and 13 ms), and md4x (Zig)‡ takes 20 and 12 ms.
- **Already on unified:** swapping in only picomark's parser makes the static build 5.9–6.5× faster and the server 8.8–9.4× faster, with the same HTML.
- **One file in a fresh process:** **15 and 15 ms** for picomark, 15 and 14 ms for tanstack-markdown\*, the fastest other JavaScript library, 3.2 and 3.2 ms for md4x (Zig)‡ and 18 and 18 ms for Sätteri (Rust).
- **Same output:** picomark's HTML matches remark's on all 150 inputs: both corpora and four fixtures, compared as parsed HTML.
- **Bundle size:** in browsers, picomark is 26.8 kB minified and gzipped with GFM, and picomark lite 14.6 kB. Only tanstack-markdown\* (7.2 kB) and marked (18.3 kB) are smaller; markdown-it is 42.8 kB and unified 50.6 kB.
- **Streaming chat:** re-rendering a streaming answer takes picomark 0.018 ms per update on average, against 0.048 ms for tanstack-markdown\*, the fastest other JavaScript library, 0.0055 ms for md4x (Zig)‡ and 0.0067 ms for Sätteri (Rust). Its slowest 1% of updates take 0.13 ms, within a 16 ms frame.

## Contenders

Markdown → HTML runs with GFM and raw HTML on, in each library's fastest documented setup ([features and setup](../bench/README.md#features)).

| Library | What it is | Version |
| --- | --- | ---: |
| picomark | `markdownToHtml` from `@picomark/node` | this repository |
| picomark lite | the same `markdownToHtml` from `@picomark/node/lite` (and `htmlToMarkdown` from `@picomark/node/html/lite`), with syntax plugins only, for faster imports and smaller bundles | this repository |
| unified + picomark | unified as below, with picomark's parser (`@picomark/node/compat`) in place of remark-parse and remark-gfm | this repository |
| Sätteri (Rust) | Rust parser, run as a native Node.js addon | 0.11.7 |
| md4x (Zig)‡ | Zig parser with component syntax, run as a native Node.js addon | 0.0.30 |
| markdown-exit | TypeScript rewrite of markdown-it | 2.1.3 |
| markdown-it | pluggable parser | 15.0.3 |
| marked | parser built for speed | 18.4.1 |
| comark | parser with components and a streaming mode for AI output | 0.10.0 |
| tanstack-markdown\* | small renderer for blogs and docs | 1.2.1 |
| unified | remark-parse, remark-gfm, remark-rehype and rehype-stringify | 11.0.5 |
| turndown | HTML → Markdown converter | 7.2.5 |
| node-html-markdown | HTML → Markdown converter | 2.0.0 |

\* Supports only part of CommonMark and GFM, by design: in our tests, it rendered about half of the npm READMEs and 1 in 10 Node.js docs pages visibly differently from unified.

‡ Its extensions, such as component syntax, math and alerts, can't be turned off, and it handles some autolinks and empty table cells differently. In our tests, it rendered 30 of the 79 npm READMEs (19 of them only because it styles alerts such as `[!NOTE]`) and 36 of the 67 Node.js docs pages (all showing the backslash of `{string\[]}`) visibly differently from unified.

These libraries optimize for different goals:

* **unified** is a general-purpose, micro-packaged ecosystem with async plugins, custom syntax extensions, and a separate hast pipeline;
* **markdown-it**, **markdown-exit**, and **marked** support custom syntax extensions and mature plugin ecosystems (and marked ships a small ~18 kB gzipped bundle);
* **Comark** focuses on component syntax and AI streaming auto-close (disabled here for equal work);
* **Sätteri** is native Rust (faster on raw parsing and cold starts, at the cost of platform-specific binaries or WASM);
* **md4x** is native Zig, with the same trade-offs, and also writes terminal output and plain text;
* **turndown** is a tiny (4.2 kB gzipped) rule-based HTML converter whose speed benchmark runs without GFM tables or task lists.

## Static site build

Renders every file of a corpus once in a fresh Node.js process, import included, as a static site generator does. The corpora are the Node.js docs (3.9 MB) and npm READMEs (2.4 MB); picomark was never tuned on the npm READMEs. Import time includes loading each library's files unbundled, which costs libraries split into many files more.

![Static site build: Node.js docs (ms, lower is better): md4x (Zig)‡ 25, Sätteri (Rust) 40, picomark lite 58, picomark 60, tanstack-markdown\* 153, markdown-exit 165, markdown-it 216, marked 264, unified + picomark 306, comark 334, unified 1980](public/benchmarks/static-build-node.svg)

![Static site build: npm READMEs (ms, lower is better): md4x (Zig)‡ 17, Sätteri (Rust) 31, picomark lite 52, picomark 53, tanstack-markdown\* 104, markdown-exit 152, markdown-it 186, unified + picomark 196, marked 197, comark 280, unified 1158](public/benchmarks/static-build-npm-readmes.svg)

## Command-line tools and serverless functions (one file, fresh process)

Imports the library and renders one median-sized file in a fresh Node.js process, as a command-line tool or a serverless function's first request does. Node.js's own startup (8.5 ms) isn't included. Import time includes loading each library's files unbundled, which costs libraries split into many files more.

![Fresh process: diagnostics_channel.md (ms, lower is better): md4x (Zig)‡ 3.2, picomark lite 12, picomark 15, tanstack-markdown\* 15, Sätteri (Rust) 18, markdown-exit 23, markdown-it 27, marked 38, comark 45, unified + picomark 49, unified 119](public/benchmarks/cold-start-node.svg)

![Fresh process: inquirer 15.0.0 README (ms, lower is better): md4x (Zig)‡ 3.2, picomark lite 14, tanstack-markdown\* 14, picomark 15, Sätteri (Rust) 18, markdown-exit 26, markdown-it 29, marked 40, comark 47, unified + picomark 48, unified 105](public/benchmarks/cold-start-npm-readmes.svg)

<details><summary>Command-line tool details</summary>

Medians of 20 runs. † varied by more than 5% between runs (coefficient of variation).

#### `diagnostics_channel.md` from the Node.js docs (40 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 8.9 | 5.6 | 15 |
| picomark lite | 3.5 | 9 † | 12 † |
| unified + picomark | 34 | 15 | 49 |
| Sätteri (Rust) | 18 † | 0.5 † | 18 † |
| md4x (Zig)‡ | 2.9 | 0.27 † | 3.2 |
| markdown-exit | 12 † | 11 | 23 |
| marked | 11 | 27 | 38 |
| markdown-it | 14 † | 12 | 27 |
| comark | 26 | 19 | 45 |
| tanstack-markdown\* | 3.7 † | 12 † | 15 |
| unified | 59 | 60 | 119 |

#### The inquirer 15.0.0 README (22 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 8.8 | 6.5 | 15 |
| picomark lite | 3.5 | 10 | 14 |
| unified + picomark | 34 | 14 | 48 |
| Sätteri (Rust) | 18 | 0.47 † | 18 |
| md4x (Zig)‡ | 2.9 † | 0.25 † | 3.2 † |
| markdown-exit | 12 † | 14 | 26 |
| marked | 12 | 28 | 40 |
| markdown-it | 14 † | 15 † | 29 † |
| comark | 26 | 21 | 47 |
| tanstack-markdown\* | 3.6 | 11 † | 14 † |
| unified | 60 | 46 | 105 |

</details>

## Long-running server

Time for one pass of the corpus once the process is warm, as in a server that stays up.

![Server, one pass: Node.js docs (ms, lower is better): md4x (Zig)‡ 20, Sätteri (Rust) 22, picomark 23, picomark lite 23, markdown-exit 78, tanstack-markdown\* 97, markdown-it 126, marked 147, unified + picomark 189, comark 197, unified 1771](public/benchmarks/server-node.svg)

![Server, one pass: npm READMEs (ms, lower is better): md4x (Zig)‡ 12, Sätteri (Rust) 13, picomark lite 15, picomark 15, tanstack-markdown\* 58, markdown-exit 59, marked 83, markdown-it 87, unified + picomark 107, comark 132, unified 948](public/benchmarks/server-npm-readmes.svg)

## Memory

Peak memory of the static build process, Node.js included.

![Peak memory, static build: Node.js docs (MiB, lower is better): md4x (Zig)‡ 67, Sätteri (Rust) 81, picomark 94, picomark lite 95, markdown-exit 113, markdown-it 115, marked 124, tanstack-markdown\* 149, comark 164, unified + picomark 200, unified 330](public/benchmarks/memory-node.svg)

![Peak memory, static build: npm READMEs (MiB, lower is better): md4x (Zig)‡ 64, Sätteri (Rust) 75, picomark lite 87, picomark 88, markdown-it 97, markdown-exit 100, marked 101, tanstack-markdown\* 111, unified + picomark 111, comark 123, unified 258](public/benchmarks/memory-npm-readmes.svg)

<details><summary>Static build, server and memory details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

#### Node.js docs (3.9 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 60 | 5.1 † | 23 | 172 | 94 | 36 † |
| picomark lite | 58 | 3.4 | 23 | 171 | 95 | 35 † |
| unified + picomark | 306 † | 31 | 189 | 21 | 200 † | 139 † |
| Sätteri (Rust) | 40 | 15 | 22 | 178 | 81 | 23 |
| md4x (Zig)‡ | 25 | 3.1 | 20 | 191 | 67 | 9.2 |
| markdown-exit | 165 | 8 | 78 | 50 | 113 † | 53 † |
| marked | 264 | 7.8 | 147 | 26 | 124 † | 61 † |
| markdown-it | 216 | 9.9 | 126 | 31 | 115 | 55 † |
| comark | 334 | 21 | 197 | 20 | 164 | 100 † |
| tanstack-markdown\* | 153 | 3.4 | 97 | 40 | 149 | 88 |
| unified | 1,980 | 56 | 1,771 | 2.2 | 330 † | 251 † |

#### npm READMEs (2.4 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 53 | 5.1 | 15 | 159 | 88 | 32 † |
| picomark lite | 52 | 3.4 | 15 | 159 | 87 | 30 † |
| unified + picomark | 196 | 31 | 107 | 23 | 111 † | 53 † |
| Sätteri (Rust) | 31 | 15 | 13 | 182 | 75 | 19 |
| md4x (Zig)‡ | 17 | 3.1 | 12 | 204 | 64 | 8.3 |
| markdown-exit | 152 | 8 | 59 † | 41 † | 100 | 41 † |
| marked | 197 | 7.9 | 83 | 29 | 101 | 42 |
| markdown-it | 186 | 11 | 87 | 28 | 97 | 39 † |
| comark | 280 | 21 | 132 | 18 | 123 † | 64 † |
| tanstack-markdown\* | 104 | 3.4 | 58 | 42 | 111 | 51 |
| unified | 1,158 | 56 | 948 | 2.6 | 258 | 197 |

</details>

## Install and bundle size

What you ship to browsers (minified and gzipped) and what you install, each with GFM.

![Browser bundle: Markdown → HTML (kB, lower is better): tanstack-markdown\* 7.2, picomark lite (browser) 15, marked 18, picomark (browser) 27, markdown-exit 39, markdown-it 43, unified 51, comark 67, md4x (Zig, WASM)‡ 105](public/benchmarks/bundle-size.svg)

One bundle that converts both ways, as an editor that pastes HTML as Markdown ships.

![Browser bundle: Markdown ↔ HTML (kB, lower is better): marked + turndown 23, picomark lite (browser) 32, picomark (browser) 43, markdown-it + turndown 47, unified 109](public/benchmarks/bundle-both-ways.svg)

![Install size (MB, lower is better): tanstack-markdown\* 0.21, picomark (browser) 0.23, markdown-exit 0.56, marked 0.75, picomark (Node.js) 0.96, comark 2.7, markdown-it 2.9, unified 3.1, md4x (Zig)‡ 3.9, Sätteri (Rust) 4.7](public/benchmarks/install-size.svg)

![Packages installed, library included (lower is better): md4x (Zig)‡ 1, tanstack-markdown\* 1, picomark (browser) 2, marked 2, picomark (Node.js) 4, Sätteri (Rust) 7, markdown-exit 9, markdown-it 10, comark 10, unified 85](public/benchmarks/packages.svg)

<details><summary>Install and bundle size details</summary>

Core has no extensions; GFM uses the same plugins as the other sections.

| Contender | Packages (core) | Packages (GFM setup) | Install size (GFM setup) | Bundle min (core) | Bundle min + gzip (core) | Bundle min + gzip (GFM setup) | Native binary |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| @picomark/node | 4 | 4 | 0.96 MB | 97.8 kB | 37.1 kB | 37.1 kB | none |
| @picomark/node/lite | 4 | 4 | 0.96 MB | 61.1 kB | 25.4 kB | 25.4 kB | none |
| @picomark/browser | 2 | 2 | 0.23 MB | 75.7 kB | 26.8 kB | 26.8 kB | none |
| @picomark/browser/lite | 2 | 2 | 0.23 MB | 39.1 kB | 14.6 kB | 14.6 kB | none |
| satteri | 7 | 7 | 4.74 MB | 65.9 kB (JS only) | 18.6 kB (JS only) | 18.6 kB (JS only) | 4.28 MB |
| md4x‡ | 1 | 1 | 3.92 MB | 129.8 kB (with WASM) | 104.5 kB (with WASM) | 104.5 kB (with WASM) | 0.38 MB |
| markdown-exit | 6 | 9 | 0.56 MB | 104.1 kB | 37.3 kB | 39.3 kB | none |
| marked | 1 | 2 | 0.75 MB | 57.3 kB | 17.1 kB | 18.3 kB | none |
| markdown-it | 7 | 10 | 2.92 MB | 98.4 kB | 40.9 kB | 42.8 kB | none |
| comark | 10 | 10 | 2.71 MB | 127.4 kB | 46.3 kB | 67.1 kB | none |
| @tanstack/markdown\* | 1 | 1 | 0.21 MB | 17.4 kB | 6.8 kB | 7.2 kB | none |
| unified | 64 | 85 | 3.09 MB | 121.7 kB | 37.1 kB | 50.6 kB | none |

| HTML → Markdown | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/node/html | 4 | 0.96 MB | 261.2 kB | 80.2 kB |
| @picomark/node/html/lite | 4 | 0.96 MB | 218.9 kB | 63.0 kB |
| @picomark/browser/html | 2 | 0.23 MB | 75.4 kB | 26.9 kB |
| @picomark/browser/html/lite | 2 | 0.23 MB | 55.3 kB | 20.3 kB |
| unified | 104 | 4.23 MB | 303.4 kB | 86.3 kB |
| turndown | 2 | 7.93 MB | 10.9 kB | 4.2 kB |
| node-html-markdown | 12 | 1.48 MB | 231.6 kB | 87.0 kB |

| Markdown ↔ HTML | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/browser | 2 | 0.23 MB | 122.0 kB | 42.9 kB |
| @picomark/browser/lite | 2 | 0.23 MB | 88.8 kB | 32.1 kB |
| unified | 106 | 4.30 MB | 383.2 kB | 109.4 kB |
| marked + turndown | 5 | 8.70 MB | 72.9 kB | 22.8 kB |
| markdown-it + turndown | 13 | 10.88 MB | 118.1 kB | 47.3 kB |

</details>

## Streaming chat responses

An AI chat re-renders the answer after every chunk of 3–20 characters as it streams in: first one message right after the import, then 20 answers of 0.5–8 kB. Only Comark uses a streaming mode; the others re-render the whole text each time.

![First message, right after import (ms, lower is better): md4x (Zig)‡ 0.76, Sätteri (Rust) 1.3, picomark lite 11, picomark 11, tanstack-markdown\* 16, markdown-exit 17, markdown-it 22, comark 29, unified + picomark 36, marked 67, unified 113](public/benchmarks/chat-first.svg)

![Later answers, per answer (ms, lower is better): md4x (Zig)‡ 0.67, Sätteri (Rust) 0.81, picomark 2.2, picomark lite 2.2, tanstack-markdown\* 5.7, markdown-exit 6.3, markdown-it 8.7, marked 9.7, comark 11, unified + picomark 11, unified 71](public/benchmarks/chat-warm.svg)

<details><summary>Streaming chat details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

| Library | First message (ms) | Per later answer (ms) | Per update, average (ms) | Slowest 1% of updates (ms) |
| --- | ---: | ---: | ---: | ---: |
| picomark | 11 † | 2.2 | 0.018 | 0.13 † |
| picomark lite | 11 † | 2.2 | 0.018 | 0.12 † |
| unified + picomark | 36 | 11 | 0.093 | 0.44 † |
| Sätteri (Rust) | 1.3 † | 0.81 | 0.0067 | 0.034 † |
| md4x (Zig)‡ | 0.76 † | 0.67 | 0.0055 | 0.026 † |
| markdown-exit | 17 | 6.3 | 0.052 | 0.32 |
| marked | 67 † | 9.7 | 0.081 | 0.4 |
| markdown-it | 22 | 8.7 | 0.073 | 0.37 † |
| comark | 29 | 11 | 0.093 | 0.46 |
| tanstack-markdown\* | 16 | 5.7 | 0.048 | 0.32 † |
| unified | 113 | 71 | 0.59 | 2.2 † |

</details>

## Plugins

Markdown → HTML with one mdast plugin, as sites that add heading IDs or rewrite links run.

These sections use small, fixed inputs in a warm process, so their MB/s can't be compared with the corpus numbers above.

### Light plugin

One plugin that moves every heading one level deeper.

![Plugin changing headings, median across inputs (MB/s, higher is better): Sätteri (Rust) 103, picomark 86, unified 1.8](public/benchmarks/plugins-light.svg)

<details><summary>Plugin changing headings: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 55 | 43 | 1.2 |
| medium (10 kB) | 92 | 130 | 1.9 |
| chat (1.4 kB) | 86 | 103 | 1.8 |

</details>

### Heavy plugin

One plugin that visits every node and counts it, without changing the output.

![Plugin visiting every node, median across inputs (MB/s, higher is better): picomark 65, Sätteri (Rust) 37, unified 1.8](public/benchmarks/plugins-heavy.svg)

<details><summary>Plugin visiting every node: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 41 | 14 | 1.3 |
| medium (10 kB) | 72 | 55 | 1.9 |
| chat (1.4 kB) | 65 | 37 † | 1.8 |

</details>

## Markdown → Markdown

Parses Markdown and writes it back, as formatters do. Comark writes Markdown in its own style, so compare it for speed only.

![Markdown → Markdown, median across inputs (MB/s, higher is better): picomark 34, comark 14, unified 1.3](public/benchmarks/markdown-output.svg)

<details><summary>Markdown → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | unified | comark |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 30 | 0.94 | 8.5 |
| medium (10 kB) | 39 | 1.4 † | 16 |
| gfm (8 kB) | 17 | 0.5 | 5.2 |
| large (511 kB) | 48 | 1.3 | 18 |
| chat (1.4 kB) | 34 † | 1.4 | 14 † |

</details>

## HTML → Markdown

Converts saved web pages to Markdown. turndown and node-html-markdown write Markdown in their own style, so compare them for speed only. node-html-markdown skips `nodedocs` (about 28 s per conversion), so its median covers 7 of 8 inputs.

![HTML → Markdown, median across inputs (MB/s, higher is better): picomark 32, picomark lite 32, node-html-markdown 16, turndown 12, unified 4.5](public/benchmarks/html-markdown.svg)

<details><summary>HTML → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | picomark lite | unified | turndown | node-html-markdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| wikipedia (336 kB) | 34 | 33 | 5.6 | 15 | 5.4 |
| mdn (179 kB) | 40 | 41 | 6.8 | 19 | 16 |
| github (405 kB) | 45 | 45 | 4.1 | 19 | 27 |
| nodedocs (1,109 kB) | 24 | 24 | 2.9 | 8.8 | skipped |
| hn (33 kB) | 31 | 31 | 4.8 | 7.8 | 18 |
| bbc (384 kB) | 56 | 55 | 12 | 40 | 18 |
| python (258 kB) | 24 | 22 | 2.9 | 7.3 † | 2.4 |
| spec-tables (255 kB) | 19 † | 19 † | 2.3 † | 6.9 | 0.27 |

</details>
