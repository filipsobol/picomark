# Benchmarks

> AMD Ryzen 7 9800X3D 8-Core Processor (8 cores, 16 threads), Linux, Node.js v26.13.0, 2026-12-13, median of 10 runs, 20 for cold start, 4 for the plugin, Markdown → Markdown and HTML → Markdown inputs. Absolute numbers vary by machine, so compare ratios. Methodology and setup: [bench/README.md](../bench/README.md).

## Highlights

- **Static site build:** picomark renders the Node.js docs and the npm READMEs in **66 and 58 ms**, import included: 1.8–2.3× faster than tanstack-markdown\*, 3.2–3.3× faster than markdown-it, 3.3–4.0× faster than marked and 20–30× faster than unified. Sätteri (Rust) takes 40 and 31 ms.
- **Long-running server:** **22 and 15 ms** per pass: 3.5–3.9× faster than markdown-exit and 3.8–4.3× faster than tanstack-markdown\*, the fastest other JavaScript libraries on each corpus. Sätteri (Rust) is 3% faster on the Node.js docs and 14% on the npm READMEs (22 and 13 ms).
- **Already on unified:** swapping in only picomark's parser makes the static build 5.6–6.1× faster and the server 9.0–9.3× faster, with the same HTML.
- **One file in a fresh process:** **20 and 21 ms** for picomark, 15 and 14 ms for tanstack-markdown\*, the fastest other JavaScript library, and 18 and 18 ms for Sätteri (Rust).
- **Same output:** picomark's HTML matches remark's on all 150 inputs: both corpora and four fixtures, compared as parsed HTML.
- **Bundle size:** in browsers, picomark is 27.9 kB minified and gzipped with GFM, and picomark lite 15.2 kB. Only tanstack-markdown\* (7.2 kB) and marked (18.3 kB) are smaller; markdown-it is 42.8 kB and unified 50.6 kB.
- **Streaming chat:** re-rendering a streaming answer takes picomark 0.018 ms per update on average, against 0.047 ms for tanstack-markdown\*, the fastest other JavaScript library, and 0.0067 ms for Sätteri (Rust). Its slowest 1% of updates take 0.13 ms, within a 16 ms frame.

## Contenders

Markdown → HTML runs with GFM and raw HTML on, in each library's fastest documented setup ([features and setup](../bench/README.md#features)).

| Library | What it is | Version |
| --- | --- | ---: |
| picomark | `markdownToHtml` from `@picomark/node` | this repository |
| picomark lite | the same `markdownToHtml` from `@picomark/node/lite` (and `htmlToMarkdown` from `@picomark/node/html/lite`), with syntax plugins only, for faster imports and smaller bundles | this repository |
| unified + picomark | unified as below, with picomark's parser (`@picomark/node/compat`) in place of remark-parse and remark-gfm | this repository |
| Sätteri (Rust) | Rust parser, run as a native Node.js addon | 0.11.7 |
| markdown-exit | TypeScript rewrite of markdown-it | 2.1.3 |
| markdown-it | pluggable parser | 15.0.3 |
| marked | parser built for speed | 18.4.1 |
| comark | parser with components and a streaming mode for AI output | 0.10.0 |
| tanstack-markdown\* | small renderer for blogs and docs | 1.2.1 |
| unified | remark-parse, remark-gfm, remark-rehype and rehype-stringify | 11.0.5 |
| turndown | HTML → Markdown converter | 7.2.5 |
| node-html-markdown | HTML → Markdown converter | 2.0.0 |

\* Supports only part of CommonMark and GFM, by design: in our tests, it rendered about half of the npm READMEs and 1 in 10 Node.js docs pages visibly differently from unified.

These libraries optimize for different goals:

* **unified** is a general-purpose, micro-packaged ecosystem with async plugins, custom syntax extensions, and a separate hast pipeline;
* **markdown-it**, **markdown-exit**, and **marked** support custom syntax extensions and mature plugin ecosystems (and marked ships a small ~18 kB gzipped bundle);
* **Comark** focuses on component syntax and AI streaming auto-close (disabled here for equal work);
* **Sätteri** is native Rust (faster on raw parsing and cold starts, at the cost of platform-specific binaries or WASM);
* **turndown** is a tiny (4.2 kB gzipped) rule-based HTML converter whose speed benchmark runs without GFM tables or task lists.

## Static site build

Renders every file of a corpus once in a fresh Node.js process, import included, as a static site generator does. The corpora are the Node.js docs (3.9 MB) and npm READMEs (2.4 MB); picomark was never tuned on the npm READMEs. Import time includes loading each library's files unbundled, which costs libraries split into many files more.

![Static site build: Node.js docs (ms, lower is better): Sätteri (Rust) 40, picomark lite 64, picomark 66, tanstack-markdown\* 153, markdown-exit 166, markdown-it 218, marked 263, unified + picomark 329, comark 340, unified 2003](public/benchmarks/static-build-node.svg)

![Static site build: npm READMEs (ms, lower is better): Sätteri (Rust) 31, picomark lite 56, picomark 58, tanstack-markdown\* 104, markdown-exit 154, markdown-it 185, marked 195, unified + picomark 203, comark 282, unified 1141](public/benchmarks/static-build-npm-readmes.svg)

## Command-line tools and serverless functions (one file, fresh process)

Imports the library and renders one median-sized file in a fresh Node.js process, as a command-line tool or a serverless function's first request does. Node.js's own startup (8.4 ms) isn't included. Import time includes loading each library's files unbundled, which costs libraries split into many files more.

![Fresh process: diagnostics_channel.md (ms, lower is better): tanstack-markdown\* 15, picomark lite 17, Sätteri (Rust) 18, picomark 20, markdown-exit 23, markdown-it 27, marked 38, comark 45, unified + picomark 54, unified 119](public/benchmarks/cold-start-node.svg)

![Fresh process: inquirer 15.0.0 README (ms, lower is better): tanstack-markdown\* 14, picomark lite 18, Sätteri (Rust) 18, picomark 21, markdown-exit 26, markdown-it 29, marked 40, comark 47, unified + picomark 53, unified 105](public/benchmarks/cold-start-npm-readmes.svg)

<details><summary>Command-line tool details</summary>

Medians of 20 runs. † varied by more than 5% between runs (coefficient of variation).

#### `diagnostics_channel.md` from the Node.js docs (40 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 14 | 6.1 | 20 |
| picomark lite | 11 | 6 | 17 |
| unified + picomark | 38 | 16 | 54 |
| Sätteri (Rust) | 18 † | 0.52 | 18 |
| markdown-exit | 12 † | 11 | 23 |
| marked | 12 | 26 | 38 |
| markdown-it | 14 | 12 | 27 |
| comark | 26 | 19 | 45 |
| tanstack-markdown\* | 3.6 † | 12 † | 15 |
| unified | 59 | 60 | 119 |

#### The inquirer 15.0.0 README (22 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 14 | 7 | 21 |
| picomark lite | 11 † | 6.8 | 18 † |
| unified + picomark | 38 | 15 | 53 |
| Sätteri (Rust) | 18 | 0.47 | 18 |
| markdown-exit | 12 † | 13 | 26 |
| marked | 11 | 28 | 40 |
| markdown-it | 14 † | 15 † | 29 |
| comark | 26 | 21 | 47 |
| tanstack-markdown\* | 3.6 † | 11 † | 14 † |
| unified | 59 | 45 | 105 |

</details>

## Long-running server

Time for one pass of the corpus once the process is warm, as in a server that stays up.

![Server, one pass: Node.js docs (ms, lower is better): Sätteri (Rust) 22, picomark lite 22, picomark 22, markdown-exit 78, tanstack-markdown\* 97, markdown-it 124, marked 145, unified + picomark 192, comark 199, unified 1796](public/benchmarks/server-node.svg)

![Server, one pass: npm READMEs (ms, lower is better): Sätteri (Rust) 13, picomark lite 15, picomark 15, tanstack-markdown\* 58, markdown-exit 60, marked 82, markdown-it 86, unified + picomark 108, comark 134, unified 966](public/benchmarks/server-npm-readmes.svg)

## Memory

Peak memory of the static build process, Node.js included.

![Peak memory, static build: Node.js docs (MiB, lower is better): Sätteri (Rust) 81, picomark lite 95, picomark 97, markdown-exit 113, markdown-it 115, marked 125, tanstack-markdown\* 147, comark 169, unified + picomark 213, unified 336](public/benchmarks/memory-node.svg)

![Peak memory, static build: npm READMEs (MiB, lower is better): Sätteri (Rust) 75, picomark lite 89, picomark 92, markdown-it 98, marked 100, markdown-exit 102, tanstack-markdown\* 111, unified + picomark 111, comark 124, unified 255](public/benchmarks/memory-npm-readmes.svg)

<details><summary>Static build, server and memory details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

#### Node.js docs (3.9 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 66 | 9.4 | 22 | 174 | 97 | 38 † |
| picomark lite | 64 | 6.8 | 22 | 174 | 95 | 36 |
| unified + picomark | 329 † | 35 | 192 | 20 | 213 † | 153 † |
| Sätteri (Rust) | 40 | 15 † | 22 | 180 | 81 | 23 |
| markdown-exit | 166 | 7.9 | 78 | 50 | 113 | 53 † |
| marked | 263 | 7.7 | 145 | 27 | 125 † | 60 † |
| markdown-it | 218 | 9.8 † | 124 | 31 | 115 | 55 † |
| comark | 340 | 22 † | 199 | 20 | 169 | 109 † |
| tanstack-markdown\* | 153 | 3.3 | 97 | 40 | 147 | 87 † |
| unified | 2,003 | 56 | 1,796 | 2.2 | 336 | 263 |

#### npm READMEs (2.4 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 58 | 9.9 † | 15 | 159 | 92 | 36 † |
| picomark lite | 56 | 6.7 | 15 | 160 | 89 | 32 † |
| unified + picomark | 203 | 35 | 108 | 23 | 111 † | 52 † |
| Sätteri (Rust) | 31 | 15 | 13 | 181 | 75 | 19 |
| markdown-exit | 154 | 7.9 | 60 † | 40 † | 102 | 43 † |
| marked | 195 | 7.8 | 82 | 29 | 100 | 40 |
| markdown-it | 185 | 11 † | 86 | 28 | 98 | 39 † |
| comark | 282 | 21 † | 134 | 18 | 124 † | 64 † |
| tanstack-markdown\* | 104 | 3.3 † | 58 | 42 | 111 | 51 |
| unified | 1,141 | 55 | 966 | 2.5 | 255 | 192 † |

</details>

## Install and bundle size

What you ship to browsers (minified and gzipped) and what you install, each with GFM.

![Browser bundle: Markdown → HTML (kB, lower is better): tanstack-markdown\* 7.2, picomark lite (browser) 15, marked 18, picomark (browser) 28, markdown-exit 39, markdown-it 43, unified 51, comark 67](public/benchmarks/bundle-size.svg)

One bundle that converts both ways, as an editor that pastes HTML as Markdown ships.

![Browser bundle: Markdown ↔ HTML (kB, lower is better): marked + turndown 23, picomark lite (browser) 33, picomark (browser) 45, markdown-it + turndown 47, unified 109](public/benchmarks/bundle-both-ways.svg)

![Install size (MB, lower is better): tanstack-markdown\* 0.21, picomark (browser) 0.34, markdown-exit 0.56, marked 0.75, picomark (Node.js) 1.1, comark 2.7, markdown-it 2.9, unified 3.1, Sätteri (Rust) 4.7](public/benchmarks/install-size.svg)

![Packages installed, library included (lower is better): tanstack-markdown\* 1, picomark (browser) 2, marked 2, picomark (Node.js) 4, Sätteri (Rust) 7, markdown-exit 9, markdown-it 10, comark 10, unified 85](public/benchmarks/packages.svg)

<details><summary>Install and bundle size details</summary>

Core has no extensions; GFM uses the same plugins as the other sections.

| Contender | Packages (core) | Packages (GFM setup) | Install size (GFM setup) | Bundle min (core) | Bundle min + gzip (core) | Bundle min + gzip (GFM setup) | Native binary |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| @picomark/node | 4 | 4 | 1.05 MB | 104.6 kB | 42.0 kB | 42.0 kB | none |
| @picomark/node/lite | 4 | 4 | 1.05 MB | 66.5 kB | 28.5 kB | 28.5 kB | none |
| @picomark/browser | 2 | 2 | 0.34 MB | 78.9 kB | 27.9 kB | 27.9 kB | none |
| @picomark/browser/lite | 2 | 2 | 0.34 MB | 40.8 kB | 15.2 kB | 15.2 kB | none |
| satteri | 7 | 7 | 4.74 MB | 65.9 kB (JS only) | 18.6 kB (JS only) | 18.6 kB (JS only) | 4.28 MB |
| markdown-exit | 6 | 9 | 0.56 MB | 104.1 kB | 37.3 kB | 39.3 kB | none |
| marked | 1 | 2 | 0.75 MB | 57.3 kB | 17.1 kB | 18.3 kB | none |
| markdown-it | 7 | 10 | 2.92 MB | 98.4 kB | 40.9 kB | 42.8 kB | none |
| comark | 10 | 10 | 2.71 MB | 127.4 kB | 46.3 kB | 67.1 kB | none |
| @tanstack/markdown\* | 1 | 1 | 0.21 MB | 17.4 kB | 6.8 kB | 7.2 kB | none |
| unified | 64 | 85 | 3.09 MB | 121.7 kB | 37.1 kB | 50.6 kB | none |

| HTML → Markdown | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/node/html | 4 | 1.05 MB | 243.4 kB | 70.8 kB |
| @picomark/node/html/lite | 4 | 1.05 MB | 221.5 kB | 63.6 kB |
| @picomark/browser/html | 2 | 0.34 MB | 80.2 kB | 28.4 kB |
| @picomark/browser/html/lite | 2 | 0.34 MB | 57.8 kB | 20.9 kB |
| unified | 104 | 4.23 MB | 303.4 kB | 86.3 kB |
| turndown | 2 | 7.93 MB | 10.9 kB | 4.2 kB |
| node-html-markdown | 12 | 1.48 MB | 231.6 kB | 87.0 kB |

| Markdown ↔ HTML | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/browser | 2 | 0.34 MB | 127.6 kB | 44.5 kB |
| @picomark/browser/lite | 2 | 0.34 MB | 92.9 kB | 33.2 kB |
| unified | 106 | 4.30 MB | 383.2 kB | 109.4 kB |
| marked + turndown | 5 | 8.70 MB | 72.9 kB | 22.8 kB |
| markdown-it + turndown | 13 | 10.88 MB | 118.1 kB | 47.3 kB |

</details>

## Streaming chat responses

An AI chat re-renders the answer after every chunk of 3–20 characters as it streams in: first one message right after the import, then 20 answers of 0.5–8 kB. Only Comark uses a streaming mode; the others re-render the whole text each time.

![First message, right after import (ms, lower is better): Sätteri (Rust) 1.2, picomark lite 12, picomark 13, tanstack-markdown\* 16, markdown-exit 18, markdown-it 22, comark 29, unified + picomark 38, marked 67, unified 113](public/benchmarks/chat-first.svg)

![Later answers, per answer (ms, lower is better): Sätteri (Rust) 0.82, picomark lite 2.2, picomark 2.2, tanstack-markdown\* 5.7, markdown-exit 6.3, markdown-it 8.7, marked 9.8, comark 11, unified + picomark 12, unified 70](public/benchmarks/chat-warm.svg)

<details><summary>Streaming chat details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

| Library | First message (ms) | Per later answer (ms) | Per update, average (ms) | Slowest 1% of updates (ms) |
| --- | ---: | ---: | ---: | ---: |
| picomark | 13 † | 2.2 | 0.018 | 0.13 † |
| picomark lite | 12 † | 2.2 | 0.018 | 0.13 † |
| unified + picomark | 38 | 12 | 0.096 | 0.47 † |
| Sätteri (Rust) | 1.2 † | 0.82 | 0.0067 | 0.036 † |
| markdown-exit | 18 | 6.3 | 0.052 | 0.32 |
| marked | 67 | 9.8 | 0.081 | 0.42 |
| markdown-it | 22 | 8.7 | 0.072 | 0.37 † |
| comark | 29 | 11 | 0.094 | 0.46 † |
| tanstack-markdown\* | 16 † | 5.7 | 0.047 | 0.32 † |
| unified | 113 | 70 | 0.58 | 2.2 † |

</details>

## Plugins

Markdown → HTML with one mdast plugin, as sites that add heading IDs or rewrite links run.

These sections use small, fixed inputs in a warm process, so their MB/s can't be compared with the corpus numbers above.

### Light plugin

One plugin that moves every heading one level deeper.

![Plugin changing headings, median across inputs (MB/s, higher is better): Sätteri (Rust) 105, picomark 80, unified 1.8](public/benchmarks/plugins-light.svg)

<details><summary>Plugin changing headings: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 50 | 44 † | 1.2 |
| medium (10 kB) | 96 | 129 | 1.9 |
| chat (1.4 kB) | 80 | 105 | 1.8 |

</details>

### Heavy plugin

One plugin that visits every node and counts it, without changing the output.

![Plugin visiting every node, median across inputs (MB/s, higher is better): picomark 60, Sätteri (Rust) 38, unified 1.8](public/benchmarks/plugins-heavy.svg)

<details><summary>Plugin visiting every node: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 38 | 14 | 1.2 |
| medium (10 kB) | 73 | 55 | 1.9 |
| chat (1.4 kB) | 60 | 38 † | 1.8 |

</details>

## Markdown → Markdown

Parses Markdown and writes it back, as formatters do. Comark writes Markdown in its own style, so compare it for speed only.

![Markdown → Markdown, median across inputs (MB/s, higher is better): picomark 35, comark 14, unified 1.4](public/benchmarks/markdown-output.svg)

<details><summary>Markdown → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | unified | comark |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 26 | 0.98 | 8.5 |
| medium (10 kB) | 41 | 1.4 | 15 |
| gfm (8 kB) | 16 | 0.55 † | 5.1 |
| large (511 kB) | 51 | 1.4 | 18 |
| chat (1.4 kB) | 35 | 1.4 | 14 |

</details>

## HTML → Markdown

Converts saved web pages to Markdown. turndown and node-html-markdown write Markdown in their own style, so compare them for speed only. node-html-markdown skips `nodedocs` (about 28 s per conversion), so its median covers 7 of 8 inputs.

![HTML → Markdown, median across inputs (MB/s, higher is better): picomark lite 32, picomark 32, node-html-markdown 17, turndown 12, unified 4.5](public/benchmarks/html-markdown.svg)

<details><summary>HTML → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | picomark lite | unified | turndown | node-html-markdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| wikipedia (336 kB) | 32 | 32 | 5.5 | 15 | 5.6 |
| mdn (179 kB) | 41 | 41 | 6.8 | 21 | 17 |
| github (405 kB) | 43 | 45 | 4.2 | 19 † | 28 |
| nodedocs (1,109 kB) | 23 | 22 † | 2.9 | 8.5 | skipped |
| hn (33 kB) | 31 | 32 | 4.8 | 7.8 | 17 |
| bbc (384 kB) | 55 | 54 | 12 | 39 | 18 |
| python (258 kB) | 24 | 23 † | 2.7 | 7.3 | 2.4 |
| spec-tables (255 kB) | 19 | 18 † | 2.3 | 6.9 | 0.27 |

</details>
