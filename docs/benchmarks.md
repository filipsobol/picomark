# Benchmarks

> AMD Ryzen 7 9800X3D 8-Core Processor (8 cores, 16 threads), Linux, Node.js v26.13.0, 2026-12-13, median of 10 runs, 20 for cold start, 4 for the plugin, Markdown → Markdown and HTML → Markdown inputs. Absolute numbers vary by machine, so compare ratios. Methodology and setup: [bench/README.md](../bench/README.md).

## Highlights

- **Static site build:** picomark renders the Node.js docs and the npm READMEs in **67 and 58 ms**, import included: 1.8–2.3× faster than tanstack-markdown\*, 3.2–3.3× faster than markdown-it, 3.4–4.0× faster than marked and 20–31× faster than unified. Sätteri (Rust) takes 40 and 31 ms.
- **Long-running server:** **23 and 15 ms** per pass: 3.5–3.9× faster than markdown-exit and 3.7–4.4× faster than tanstack-markdown\*, the fastest other JavaScript libraries on each corpus. Sätteri (Rust) is 2% faster on the Node.js docs and 15% on the npm READMEs (22 and 13 ms).
- **Already on unified:** swapping in only picomark's parser makes the static build 5.5–6.5× faster and the server 8.8–9.4× faster, with the same HTML.
- **One file in a fresh process:** **20 and 21 ms** for picomark, 15 and 14 ms for tanstack-markdown\*, the fastest other JavaScript library, and 18 and 19 ms for Sätteri (Rust).
- **Same output:** picomark's HTML matches remark's on all 150 inputs: both corpora and four fixtures, compared as parsed HTML.
- **Bundle size:** in browsers, picomark is 28.0 kB minified and gzipped with GFM, and picomark lite 15.7 kB. Only tanstack-markdown\* (7.2 kB) and marked (18.3 kB) are smaller; markdown-it is 42.8 kB and unified 50.6 kB.
- **Streaming chat:** re-rendering a streaming answer takes picomark 0.018 ms per update on average, against 0.048 ms for tanstack-markdown\*, the fastest other JavaScript library, and 0.0067 ms for Sätteri (Rust). Its slowest 1% of updates take 0.13 ms, within a 16 ms frame.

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

![Static site build: Node.js docs (ms, lower is better): Sätteri (Rust) 40, picomark lite 65, picomark 67, tanstack-markdown\* 154, markdown-exit 170, markdown-it 221, marked 271, unified + picomark 319, comark 340, unified 2072](public/benchmarks/static-build-node.svg)

![Static site build: npm READMEs (ms, lower is better): Sätteri (Rust) 31, picomark lite 56, picomark 58, tanstack-markdown\* 104, markdown-exit 152, markdown-it 186, marked 195, unified + picomark 205, comark 279, unified 1134](public/benchmarks/static-build-npm-readmes.svg)

## Command-line tools and serverless functions (one file, fresh process)

Imports the library and renders one median-sized file in a fresh Node.js process, as a command-line tool or a serverless function's first request does. Node.js's own startup (8.5 ms) isn't included. Import time includes loading each library's files unbundled, which costs libraries split into many files more.

![Fresh process: diagnostics_channel.md (ms, lower is better): tanstack-markdown\* 15, picomark lite 17, Sätteri (Rust) 18, picomark 20, markdown-exit 23, markdown-it 26, marked 38, comark 45, unified + picomark 54, unified 118](public/benchmarks/cold-start-node.svg)

![Fresh process: inquirer 15.0.0 README (ms, lower is better): tanstack-markdown\* 14, picomark lite 18, Sätteri (Rust) 19, picomark 21, markdown-exit 26, markdown-it 29, marked 40, comark 46, unified + picomark 53, unified 103](public/benchmarks/cold-start-npm-readmes.svg)

<details><summary>Command-line tool details</summary>

Medians of 20 runs. † varied by more than 5% between runs (coefficient of variation).

#### `diagnostics_channel.md` from the Node.js docs (40 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 14 † | 6.1 | 20 |
| picomark lite | 11 | 6 | 17 |
| unified + picomark | 38 | 16 | 54 |
| Sätteri (Rust) | 18 | 0.51 † | 18 |
| markdown-exit | 12 † | 11 | 23 |
| marked | 11 | 26 | 38 |
| markdown-it | 14 † | 12 † | 26 |
| comark | 26 | 19 | 45 |
| tanstack-markdown\* | 3.6 | 12 | 15 |
| unified | 58 | 60 | 118 |

#### The inquirer 15.0.0 README (22 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 14 | 7 | 21 |
| picomark lite | 11 † | 6.8 | 18 |
| unified + picomark | 38 | 15 | 53 |
| Sätteri (Rust) | 18 | 0.48 † | 19 |
| markdown-exit | 12 † | 13 | 26 |
| marked | 11 | 28 | 40 |
| markdown-it | 14 † | 15 | 29 |
| comark | 26 | 21 | 46 |
| tanstack-markdown\* | 3.6 | 11 † | 14 † |
| unified | 58 | 45 | 103 |

</details>

## Long-running server

Time for one pass of the corpus once the process is warm, as in a server that stays up.

![Server, one pass: Node.js docs (ms, lower is better): Sätteri (Rust) 22, picomark lite 23, picomark 23, markdown-exit 80, tanstack-markdown\* 99, markdown-it 133, marked 147, unified + picomark 199, comark 202, unified 1860](public/benchmarks/server-node.svg)

![Server, one pass: npm READMEs (ms, lower is better): Sätteri (Rust) 13, picomark 15, picomark lite 16, tanstack-markdown\* 57, markdown-exit 61, marked 83, markdown-it 86, unified + picomark 108, comark 132, unified 950](public/benchmarks/server-npm-readmes.svg)

## Memory

Peak memory of the static build process, Node.js included.

![Peak memory, static build: Node.js docs (MiB, lower is better): Sätteri (Rust) 81, picomark lite 96, picomark 97, markdown-it 114, markdown-exit 114, marked 125, tanstack-markdown\* 149, comark 166, unified + picomark 214, unified 327](public/benchmarks/memory-node.svg)

![Peak memory, static build: npm READMEs (MiB, lower is better): Sätteri (Rust) 75, picomark lite 90, picomark 91, markdown-it 98, markdown-exit 99, marked 100, tanstack-markdown\* 111, unified + picomark 111, comark 122, unified 253](public/benchmarks/memory-npm-readmes.svg)

<details><summary>Static build, server and memory details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

#### Node.js docs (3.9 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 67 | 9.6 | 23 | 171 | 97 | 38 |
| picomark lite | 65 | 6.9 | 23 | 171 | 96 | 38 † |
| unified + picomark | 319 † | 35 † | 199 | 20 | 214 † | 154 † |
| Sätteri (Rust) | 40 † | 15 † | 22 † | 174 † | 81 | 23 |
| markdown-exit | 170 † | 8 † | 80 | 49 | 114 | 54 † |
| marked | 271 † | 7.9 † | 147 | 26 | 125 † | 60 † |
| markdown-it | 221 | 10 † | 133 | 29 | 114 | 54 † |
| comark | 340 | 22 † | 202 | 19 | 166 † | 106 † |
| tanstack-markdown\* | 154 | 3.3 † | 99 | 39 | 149 | 88 |
| unified | 2,072 | 57 | 1,860 | 2.1 | 327 | 255 |

#### npm READMEs (2.4 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 58 | 9.9 | 15 | 157 | 91 | 33 † |
| picomark lite | 56 | 6.8 | 16 | 155 | 90 | 33 † |
| unified + picomark | 205 † | 35 | 108 | 23 | 111 † | 52 † |
| Sätteri (Rust) | 31 | 15 | 13 | 181 | 75 | 19 |
| markdown-exit | 152 | 8 † | 61 † | 40 † | 99 | 41 † |
| marked | 195 | 7.9 | 83 | 29 | 100 | 40 |
| markdown-it | 186 | 11 † | 86 | 28 | 98 | 40 |
| comark | 279 | 21 | 132 | 18 | 122 † | 62 † |
| tanstack-markdown\* | 104 | 3.3 | 57 | 42 | 111 | 51 |
| unified | 1,134 | 56 | 950 | 2.6 | 253 | 191 |

</details>

## Install and bundle size

What you ship to browsers (minified and gzipped) and what you install, each with GFM.

![Browser bundle: Markdown → HTML (kB, lower is better): tanstack-markdown\* 7.2, picomark lite (browser) 16, marked 18, picomark (browser) 28, markdown-exit 39, markdown-it 43, unified 51, comark 67](public/benchmarks/bundle-size.svg)

One bundle that converts both ways, as an editor that pastes HTML as Markdown ships.

![Browser bundle: Markdown ↔ HTML (kB, lower is better): marked + turndown 23, picomark lite (browser) 34, picomark (browser) 45, markdown-it + turndown 47, unified 109](public/benchmarks/bundle-both-ways.svg)

![Install size (MB, lower is better): tanstack-markdown\* 0.21, picomark (browser) 0.34, markdown-exit 0.56, marked 0.75, picomark (Node.js) 1.1, comark 2.7, markdown-it 2.9, unified 3.1, Sätteri (Rust) 4.7](public/benchmarks/install-size.svg)

![Packages installed, library included (lower is better): tanstack-markdown\* 1, picomark (browser) 2, marked 2, picomark (Node.js) 4, Sätteri (Rust) 7, markdown-exit 9, markdown-it 10, comark 10, unified 85](public/benchmarks/packages.svg)

<details><summary>Install and bundle size details</summary>

Core has no extensions; GFM uses the same plugins as the other sections.

| Contender | Packages (core) | Packages (GFM setup) | Install size (GFM setup) | Bundle min (core) | Bundle min + gzip (core) | Bundle min + gzip (GFM setup) | Native binary |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| @picomark/node | 4 | 4 | 1.05 MB | 105.4 kB | 42.2 kB | 42.2 kB | none |
| @picomark/node/lite | 4 | 4 | 1.05 MB | 68.1 kB | 29.0 kB | 29.0 kB | none |
| @picomark/browser | 2 | 2 | 0.34 MB | 79.6 kB | 28.0 kB | 28.0 kB | none |
| @picomark/browser/lite | 2 | 2 | 0.34 MB | 42.4 kB | 15.7 kB | 15.7 kB | none |
| satteri | 7 | 7 | 4.74 MB | 65.9 kB (JS only) | 18.6 kB (JS only) | 18.6 kB (JS only) | 4.28 MB |
| markdown-exit | 6 | 9 | 0.56 MB | 104.1 kB | 37.3 kB | 39.3 kB | none |
| marked | 1 | 2 | 0.75 MB | 57.3 kB | 17.1 kB | 18.3 kB | none |
| markdown-it | 7 | 10 | 2.92 MB | 98.4 kB | 40.9 kB | 42.8 kB | none |
| comark | 10 | 10 | 2.71 MB | 127.4 kB | 46.3 kB | 67.1 kB | none |
| @tanstack/markdown\* | 1 | 1 | 0.21 MB | 17.4 kB | 6.8 kB | 7.2 kB | none |
| unified | 64 | 85 | 3.09 MB | 121.7 kB | 37.1 kB | 50.6 kB | none |

| HTML → Markdown | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/node/html | 4 | 1.05 MB | 243.5 kB | 70.8 kB |
| @picomark/node/html/lite | 4 | 1.05 MB | 222.7 kB | 63.8 kB |
| @picomark/browser/html | 2 | 0.34 MB | 80.2 kB | 28.3 kB |
| @picomark/browser/html/lite | 2 | 0.34 MB | 59.5 kB | 21.5 kB |
| unified | 104 | 4.23 MB | 303.4 kB | 86.3 kB |
| turndown | 2 | 7.93 MB | 10.9 kB | 4.2 kB |
| node-html-markdown | 12 | 1.48 MB | 231.6 kB | 87.0 kB |

| Markdown ↔ HTML | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/browser | 2 | 0.34 MB | 128.0 kB | 44.5 kB |
| @picomark/browser/lite | 2 | 0.34 MB | 95.4 kB | 33.9 kB |
| unified | 106 | 4.30 MB | 383.2 kB | 109.4 kB |
| marked + turndown | 5 | 8.70 MB | 72.9 kB | 22.8 kB |
| markdown-it + turndown | 13 | 10.88 MB | 118.1 kB | 47.3 kB |

</details>

## Streaming chat responses

An AI chat re-renders the answer after every chunk of 3–20 characters as it streams in: first one message right after the import, then 20 answers of 0.5–8 kB. Only Comark uses a streaming mode; the others re-render the whole text each time.

![First message, right after import (ms, lower is better): Sätteri (Rust) 1.2, picomark lite 12, picomark 12, tanstack-markdown\* 16, markdown-exit 17, markdown-it 21, comark 29, unified + picomark 38, marked 67, unified 112](public/benchmarks/chat-first.svg)

![Later answers, per answer (ms, lower is better): Sätteri (Rust) 0.81, picomark lite 2.2, picomark 2.2, tanstack-markdown\* 5.8, markdown-exit 6.3, markdown-it 8.7, marked 9.9, comark 11, unified + picomark 12, unified 70](public/benchmarks/chat-warm.svg)

<details><summary>Streaming chat details</summary>

Medians of 10 runs. † varied by more than 5% between runs (coefficient of variation).

| Library | First message (ms) | Per later answer (ms) | Per update, average (ms) | Slowest 1% of updates (ms) |
| --- | ---: | ---: | ---: | ---: |
| picomark | 12 | 2.2 | 0.018 | 0.13 † |
| picomark lite | 12 | 2.2 | 0.018 | 0.13 † |
| unified + picomark | 38 | 12 | 0.096 | 0.45 † |
| Sätteri (Rust) | 1.2 † | 0.81 | 0.0067 | 0.033 † |
| markdown-exit | 17 † | 6.3 | 0.053 | 0.32 † |
| marked | 67 | 9.9 | 0.082 | 0.41 |
| markdown-it | 21 | 8.7 | 0.072 | 0.36 † |
| comark | 29 | 11 | 0.094 | 0.46 |
| tanstack-markdown\* | 16 | 5.8 | 0.048 | 0.33 † |
| unified | 112 | 70 | 0.58 | 2.1 |

</details>

## Plugins

Markdown → HTML with one mdast plugin, as sites that add heading IDs or rewrite links run.

These sections use small, fixed inputs in a warm process, so their MB/s can't be compared with the corpus numbers above.

### Light plugin

One plugin that moves every heading one level deeper.

![Plugin changing headings, median across inputs (MB/s, higher is better): Sätteri (Rust) 102, picomark 79, unified 1.7](public/benchmarks/plugins-light.svg)

<details><summary>Plugin changing headings: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 53 | 44 | 1.3 |
| medium (10 kB) | 95 | 130 | 1.9 |
| chat (1.4 kB) | 79 | 102 | 1.7 |

</details>

### Heavy plugin

One plugin that visits every node and counts it, without changing the output.

![Plugin visiting every node, median across inputs (MB/s, higher is better): picomark 60, Sätteri (Rust) 38, unified 1.8](public/benchmarks/plugins-heavy.svg)

<details><summary>Plugin visiting every node: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 37 | 15 | 1.3 |
| medium (10 kB) | 74 | 54 | 1.9 |
| chat (1.4 kB) | 60 | 38 | 1.8 |

</details>

## Markdown → Markdown

Parses Markdown and writes it back, as formatters do. Comark writes Markdown in its own style, so compare it for speed only.

![Markdown → Markdown, median across inputs (MB/s, higher is better): picomark 35, comark 14, unified 1.4](public/benchmarks/markdown-output.svg)

<details><summary>Markdown → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | unified | comark |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 26 | 0.98 | 8.5 |
| medium (10 kB) | 41 | 1.5 | 15 |
| gfm (8 kB) | 16 | 0.55 | 5.1 |
| large (511 kB) | 54 | 1.4 | 19 |
| chat (1.4 kB) | 35 | 1.4 | 14 |

</details>

## HTML → Markdown

Converts saved web pages to Markdown. turndown and node-html-markdown write Markdown in their own style, so compare them for speed only. node-html-markdown skips `nodedocs` (about 28 s per conversion), so its median covers 7 of 8 inputs.

![HTML → Markdown, median across inputs (MB/s, higher is better): picomark 32, picomark lite 32, node-html-markdown 17, turndown 12, unified 4.5](public/benchmarks/html-markdown.svg)

<details><summary>HTML → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs (coefficient of variation).

| Input | picomark | picomark lite | unified | turndown | node-html-markdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| wikipedia (336 kB) | 33 | 32 | 5.5 | 15 | 5.5 |
| mdn (179 kB) | 41 | 41 | 7.1 † | 21 | 17 |
| github (405 kB) | 45 | 45 | 4.2 | 19 | 28 |
| nodedocs (1,109 kB) | 23 | 23 | 2.9 | 8.9 | skipped |
| hn (33 kB) | 32 | 32 | 4.8 | 7.9 | 18 |
| bbc (384 kB) | 55 | 55 | 12 | 40 | 18 |
| python (258 kB) | 22 | 24 | 3 | 7.5 | 2.4 |
| spec-tables (255 kB) | 19 | 18 | 2.4 † | 6.8 | 0.27 |

</details>
