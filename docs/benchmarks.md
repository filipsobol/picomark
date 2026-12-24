# Benchmarks

This page shows how fast picomark and other Markdown libraries are, how much memory they use, and how big they are. The times depend on the computer, so compare the libraries with each other rather than the exact numbers.

## Highlights

- **Static site build:** picomark is ~2.3× faster than the next fastest JavaScript library, and ~28× faster than unified.
- **Long-running server:** picomark is ~3.8× faster than the next fastest JavaScript library, and ~74× faster than unified.
- **Native libraries:** Sätteri (Rust) and md4x (Zig) are faster than picomark in both.
- **Already on unified?** Replacing only its parser with picomark makes builds ~6.3× faster, with the same HTML.
- **Bundle size:** 28 kB minified and gzipped, or 15 kB for picomark lite. tanstack-markdown is 7.2 kB, marked 18 kB, markdown-it 43 kB and unified 51 kB.
- **Same output:** the HTML has the same structure and text as unified's for 150 of 150 test files.

## Contenders

Each library runs in its fastest documented setup, with GitHub Flavored Markdown and raw HTML turned on.

| Library | Version |
| --- | ---: |
| picomark | this repository |
| picomark lite | this repository |
| unified + picomark | this repository |
| Sätteri (Rust) | 0.12.0 |
| md4x (Zig)[^md4x] | 0.0.30 |
| markdown-exit | 2.1.3 |
| markdown-it | 15.0.3 |
| marked | 18.4.1 |
| comark | 0.10.0 |
| tanstack-markdown[^tanstack-markdown] | 1.2.1 |
| unified | 11.0.5 |
| turndown | 7.2.5 |
| node-html-markdown | 2.0.0 |

picomark is in the results three times:

- **picomark** is `markdownToHtml` from `@picomark/node`, with support for all [plugins](plugins.md).
- **picomark lite** is the smaller `@picomark/node/lite`. It gives the same HTML, but can't run document plugins. See [which import should I use?](getting-started.md#which-import-should-i-use)
- **unified + picomark** is unified with only its parser replaced by picomark, so you can keep your remark and rehype plugins. See [migrating from unified](migrating.md#step-1-replace-the-parser).

Sätteri and md4x are native libraries, written in Rust and Zig. They are faster than picomark in most of these benchmarks, but need a binary for each platform, or WebAssembly. turndown and node-html-markdown only convert HTML to Markdown.

## Static site build

This benchmark measures how long a static site generator spends on Markdown: a new Node.js process imports the library and renders every file once. We use two sets of files: the Node.js docs (67 files, 3.9 MB) and the READMEs of popular npm packages (79 files, 2.4 MB).

![Static site build: Node.js docs (ms, lower is better): md4x (Zig) 25, Sätteri (Rust) 31, picomark lite 58, picomark 60, tanstack-markdown 154, markdown-exit 168, markdown-it 220, marked 266, unified + picomark 309, comark 338, unified 2061](public/benchmarks/static-build-node.svg)

![Static site build: npm READMEs (ms, lower is better): md4x (Zig) 17, Sätteri (Rust) 25, picomark lite 51, picomark 53, tanstack-markdown 104, markdown-exit 156, markdown-it 187, marked 197, unified + picomark 199, comark 284, unified 1166](public/benchmarks/static-build-npm-readmes.svg)

## Command-line tools and serverless functions

A new Node.js process imports the library and renders one file, as a command-line tool does, or a serverless function for its first request. The file is the median-sized one of each set. Node.js's own startup isn't included. The libraries aren't bundled, which slows down those made of many files, such as unified.

![One file: Node.js docs, 40 kB (ms, lower is better): md4x (Zig) 3.2, picomark lite 12, picomark 15, tanstack-markdown 15, Sätteri (Rust) 20, markdown-exit 23, markdown-it 27, marked 39, comark 46, unified + picomark 50, unified 121](public/benchmarks/cold-start-node.svg)

![One file: npm READMEs, 22 kB (ms, lower is better): md4x (Zig) 3.1, picomark lite 14, tanstack-markdown 15, picomark 16, Sätteri (Rust) 20, markdown-exit 26, markdown-it 30, marked 40, comark 47, unified + picomark 49, unified 106](public/benchmarks/cold-start-npm-readmes.svg)

<details><summary>Command-line tool details</summary>

Medians of 20 runs. † varied by more than 5% between runs.

#### `diagnostics_channel.md` from the Node.js docs (40 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 8.9 | 5.8 | 15 |
| picomark lite | 3.4 | 9.1 † | 12 † |
| unified + picomark | 34 | 16 | 50 |
| Sätteri (Rust) | 19 | 0.46 | 20 |
| md4x (Zig) | 2.9 † | 0.28 † | 3.2 † |
| markdown-exit | 12 † | 11 | 23 |
| marked | 12 | 27 | 39 |
| markdown-it | 14 † | 12 | 27 |
| comark | 26 | 19 | 46 |
| tanstack-markdown | 3.6 † | 12 † | 15 |
| unified | 60 | 61 | 121 |

#### The inquirer 15.0.0 README (22 kB)

| Library | Import (ms) | First render (ms) | Total (ms) |
| --- | ---: | ---: | ---: |
| picomark | 8.8 | 6.8 | 16 |
| picomark lite | 3.4 | 11 | 14 |
| unified + picomark | 34 | 14 | 49 |
| Sätteri (Rust) | 19 | 0.42 † | 20 |
| md4x (Zig) | 2.9 | 0.23 † | 3.1 |
| markdown-exit | 12 † | 14 | 26 |
| marked | 12 † | 28 | 40 |
| markdown-it | 14 † | 15 † | 30 |
| comark | 26 | 21 | 47 |
| tanstack-markdown | 3.6 | 11 † | 15 † |
| unified | 59 | 47 | 106 |

</details>

## Long-running server

This benchmark renders the same files in a process that has been running for a while, as on a server. JavaScript libraries are faster here, because the engine has optimized their code by then. The time is for rendering every file once.

![Server, one pass: Node.js docs (ms, lower is better): Sätteri (Rust) 12, md4x (Zig) 20, picomark 22, picomark lite 22, markdown-exit 80, tanstack-markdown 98, markdown-it 126, marked 148, unified + picomark 187, comark 200, unified 1829](public/benchmarks/server-node.svg)

![Server, one pass: npm READMEs (ms, lower is better): Sätteri (Rust) 6.7, md4x (Zig) 12, picomark 15, picomark lite 15, tanstack-markdown 59, markdown-exit 60, marked 84, markdown-it 87, unified + picomark 107, comark 136, unified 972](public/benchmarks/server-npm-readmes.svg)

## Memory

The charts show the most memory that the process of the static site build used, including Node.js itself.

![Peak memory, static build: Node.js docs (MiB, lower is better): md4x (Zig) 67, Sätteri (Rust) 82, picomark lite 94, picomark 95, markdown-exit 114, markdown-it 114, marked 124, tanstack-markdown 147, comark 161, unified + picomark 202, unified 337](public/benchmarks/memory-node.svg)

![Peak memory, static build: npm READMEs (MiB, lower is better): md4x (Zig) 64, Sätteri (Rust) 76, picomark lite 89, picomark 90, markdown-it 97, marked 99, markdown-exit 99, unified + picomark 111, tanstack-markdown 111, comark 124, unified 255](public/benchmarks/memory-npm-readmes.svg)

<details><summary>Static build, server and memory details</summary>

Medians of 10 runs. † varied by more than 5% between runs.

#### Node.js docs (3.9 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 60 † | 5 | 22 | 177 | 95 | 37 † |
| picomark lite | 58 | 3.4 | 22 | 177 | 94 | 36 † |
| unified + picomark | 309 | 31 | 187 | 21 | 202 † | 141 † |
| Sätteri (Rust) | 31 | 15 † | 12 | 323 | 82 | 25 |
| md4x (Zig) | 25 | 3.1 | 20 | 191 | 67 | 9.1 |
| markdown-exit | 168 | 7.9 | 80 | 49 | 114 | 54 † |
| marked | 266 | 7.8 | 148 | 26 | 124 † | 61 † |
| markdown-it | 220 | 10 † | 126 | 31 | 114 | 55 † |
| comark | 338 | 21 | 200 | 19 | 161 | 100 † |
| tanstack-markdown | 154 | 3.4 | 98 | 40 | 147 | 88 |
| unified | 2,061 | 56 | 1,829 | 2.1 | 337 † | 262 † |

#### npm READMEs (2.4 MB)

| Library | Total, import included (ms) | Import (ms) | Server pass (ms) | Server speed (MB/s) | Peak memory (MiB) | Held after build (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| picomark | 53 | 5.1 | 15 | 162 | 90 | 32 † |
| picomark lite | 51 | 3.3 | 15 | 161 | 89 | 33 † |
| unified + picomark | 199 | 31 | 107 | 23 | 111 † | 53 † |
| Sätteri (Rust) | 25 † | 16 † | 6.7 | 361 | 76 | 20 |
| md4x (Zig) | 17 | 3.2 † | 12 | 204 | 64 | 8 † |
| markdown-exit | 156 | 7.9 † | 60 † | 40 † | 99 | 40 † |
| marked | 197 | 7.8 | 84 | 29 | 99 | 40 |
| markdown-it | 187 | 11 | 87 | 28 | 97 | 38 † |
| comark | 284 | 22 | 136 | 18 | 124 † | 64 † |
| tanstack-markdown | 104 | 3.3 | 59 | 41 | 111 | 52 |
| unified | 1,166 | 57 | 972 † | 2.5 | 255 | 191 † |

</details>

## Install and bundle size

This chart shows what visitors of a page download, minified and gzipped, when it renders Markdown in the browser.

![Browser bundle: Markdown → HTML (kB, lower is better): tanstack-markdown 7.2, picomark lite (browser) 15, marked 18, picomark (browser) 28, markdown-exit 39, markdown-it 43, unified 51, comark 67, md4x (Zig, WASM) 105](public/benchmarks/bundle-size.svg)

This chart shows the same for a page that also turns HTML back into Markdown, as an editor does.

![Browser bundle: Markdown ↔ HTML (kB, lower is better): marked + turndown 23, picomark lite (browser) 33, picomark (browser) 44, markdown-it + turndown 47, unified 109](public/benchmarks/bundle-both-ways.svg)

The last two charts show what npm installs, with all dependencies.

![Install size (MB, lower is better): tanstack-markdown 0.21, picomark (browser) 0.24, markdown-exit 0.56, marked 0.75, picomark (Node.js) 0.97, comark 2.7, markdown-it 2.9, unified 3.1, md4x (Zig) 3.9, Sätteri (Rust) 4.9](public/benchmarks/install-size.svg)

![Packages installed (lower is better): md4x (Zig) 1, tanstack-markdown 1, picomark (browser) 2, marked 2, picomark (Node.js) 4, Sätteri (Rust) 7, markdown-exit 9, markdown-it 10, comark 10, unified 85](public/benchmarks/packages.svg)

<details><summary>Install and bundle size details</summary>

"Core" is the library alone. "GFM setup" adds the plugins it needs for GitHub Flavored Markdown, as in all benchmarks.

| Library | Packages (core) | Packages (GFM setup) | Install size (GFM setup) | Bundle min (core) | Bundle min + gzip (core) | Bundle min + gzip (GFM setup) | Native binary |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| @picomark/node | 4 | 4 | 0.97 MB | 99.7 kB | 38.0 kB | 38.0 kB | none |
| @picomark/node/lite | 4 | 4 | 0.97 MB | 62.6 kB | 26.0 kB | 26.0 kB | none |
| @picomark/browser | 2 | 2 | 0.24 MB | 77.7 kB | 27.6 kB | 27.6 kB | none |
| @picomark/browser/lite | 2 | 2 | 0.24 MB | 40.5 kB | 15.3 kB | 15.3 kB | none |
| satteri | 7 | 7 | 4.85 MB | 75.4 kB (JS only) | 22.1 kB (JS only) | 22.1 kB (JS only) | 4.35 MB |
| md4x | 1 | 1 | 3.92 MB | 129.8 kB (with WASM) | 104.5 kB (with WASM) | 104.5 kB (with WASM) | 0.38 MB |
| markdown-exit | 6 | 9 | 0.56 MB | 104.1 kB | 37.3 kB | 39.3 kB | none |
| marked | 1 | 2 | 0.75 MB | 57.3 kB | 17.1 kB | 18.3 kB | none |
| markdown-it | 7 | 10 | 2.92 MB | 98.4 kB | 40.9 kB | 42.8 kB | none |
| comark | 10 | 10 | 2.71 MB | 127.4 kB | 46.3 kB | 67.1 kB | none |
| @tanstack/markdown | 1 | 1 | 0.21 MB | 17.4 kB | 6.8 kB | 7.2 kB | none |
| unified | 64 | 85 | 3.09 MB | 121.7 kB | 37.1 kB | 50.6 kB | none |

| HTML → Markdown | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/node/html | 4 | 0.97 MB | 261.6 kB | 80.4 kB |
| @picomark/node/html/lite | 4 | 0.97 MB | 219.2 kB | 63.2 kB |
| @picomark/browser/html | 2 | 0.24 MB | 75.9 kB | 27.1 kB |
| @picomark/browser/html/lite | 2 | 0.24 MB | 55.6 kB | 20.4 kB |
| unified | 104 | 4.23 MB | 303.4 kB | 86.3 kB |
| turndown | 2 | 7.93 MB | 10.9 kB | 4.2 kB |
| node-html-markdown | 12 | 1.48 MB | 231.6 kB | 87.0 kB |

| Markdown ↔ HTML | Packages | Install size | Bundle min | Bundle min + gzip |
| --- | ---: | ---: | ---: | ---: |
| @picomark/browser | 2 | 0.24 MB | 124.0 kB | 43.8 kB |
| @picomark/browser/lite | 2 | 0.24 MB | 90.5 kB | 32.8 kB |
| unified | 106 | 4.30 MB | 383.2 kB | 109.4 kB |
| marked + turndown | 5 | 8.70 MB | 72.9 kB | 22.8 kB |
| markdown-it + turndown | 13 | 10.88 MB | 118.1 kB | 47.3 kB |

</details>

## Streaming chat responses

An AI chat shows the answer while it's being written, so it renders the text again each time a few more characters arrive. We stream one message right after the import, and then 20 more. comark updates its previous result, while the other libraries render the whole text each time.

![First message, right after import (ms, lower is better): md4x (Zig) 0.82, Sätteri (Rust) 1.1, picomark 11, picomark lite 11, tanstack-markdown 16, markdown-exit 18, markdown-it 21, comark 29, unified + picomark 37, marked 68, unified 115](public/benchmarks/chat-first.svg)

![Later answers, per answer (ms, lower is better): Sätteri (Rust) 0.6, md4x (Zig) 0.67, picomark 2.1, picomark lite 2.2, tanstack-markdown 5.8, markdown-exit 6.4, markdown-it 8.8, marked 9.8, comark 11, unified + picomark 11, unified 71](public/benchmarks/chat-warm.svg)

<details><summary>Streaming chat details</summary>

Medians of 10 runs. † varied by more than 5% between runs.

| Library | First message (ms) | Per later answer (ms) | Per update, average (ms) | Slowest 1% of updates (ms) |
| --- | ---: | ---: | ---: | ---: |
| picomark | 11 † | 2.1 | 0.018 | 0.13 † |
| picomark lite | 11 † | 2.2 | 0.018 | 0.13 † |
| unified + picomark | 37 | 11 | 0.094 | 0.45 † |
| Sätteri (Rust) | 1.1 † | 0.6 | 0.005 | 0.031 † |
| md4x (Zig) | 0.82 † | 0.67 | 0.0055 | 0.026 † |
| markdown-exit | 18 | 6.4 | 0.052 | 0.32 † |
| marked | 68 | 9.8 | 0.082 | 0.41 |
| markdown-it | 21 | 8.8 | 0.073 | 0.37 |
| comark | 29 | 11 | 0.095 | 0.46 † |
| tanstack-markdown | 16 † | 5.8 | 0.049 † | 0.35 † |
| unified | 115 | 71 | 0.59 | 2.2 † |

</details>

## Plugins

These benchmarks convert Markdown to HTML and run a plugin that changes the parsed document on the way. They include only the libraries whose plugins can do that, so that all of them run the same plugin.

From here on, we convert a few fixed inputs many times and measure speed, so higher is better. These numbers can't be compared with the ones above.

### Light plugin

The plugin moves every heading one level deeper, so it changes only a few nodes.

![Plugin changing headings, median across inputs (MB/s, higher is better): Sätteri (Rust) 128, picomark 92, unified 1.7](public/benchmarks/plugins-light.svg)

<details><summary>Plugin changing headings: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs.

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 54 | 48 | 1.2 |
| medium (10 kB) | 95 | 178 | 1.8 |
| chat (1.4 kB) | 92 | 128 | 1.7 |

</details>

### Heavy plugin

The plugin visits and counts every node, without changing any.

![Plugin visiting every node, median across inputs (MB/s, higher is better): picomark 64, Sätteri (Rust) 40, unified 1.7](public/benchmarks/plugins-heavy.svg)

<details><summary>Plugin visiting every node: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs.

| Input | picomark | Sätteri (Rust) | unified |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 41 | 14 | 1.2 |
| medium (10 kB) | 70 | 62 | 1.9 |
| chat (1.4 kB) | 64 | 40 | 1.7 |

</details>

## Markdown → Markdown

This benchmark parses Markdown and writes it back, as a formatter does. picomark and unified write almost the same Markdown, while comark has its own style.

![Markdown → Markdown, median across inputs (MB/s, higher is better): picomark 34, comark 14, unified 1.3](public/benchmarks/markdown-output.svg)

<details><summary>Markdown → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs.

| Input | picomark | unified | comark |
| --- | ---: | ---: | ---: |
| small (0.2 kB) | 30 | 0.96 | 8.4 |
| medium (10 kB) | 39 | 1.4 | 15 |
| gfm (8 kB) | 17 | 0.52 | 5.1 |
| large (511 kB) | 48 | 1.3 | 18 |
| chat (1.4 kB) | 34 | 1.3 | 14 |

</details>

## HTML → Markdown

This benchmark converts saved web pages, such as a Wikipedia article and a GitHub page, to Markdown. turndown and node-html-markdown write Markdown in their own style, and turndown does less work, as it writes tables, task lists and strikethrough as plain text. node-html-markdown skips the `nodedocs` page, as it takes about 28 s per conversion.

![HTML → Markdown, median across inputs (MB/s, higher is better): picomark lite 32, picomark 32, node-html-markdown 16, turndown 11, unified 4.2](public/benchmarks/html-markdown.svg)

<details><summary>HTML → Markdown: MB/s per input</summary>

Medians of 4 runs. † varied by more than 5% between runs.

| Input | picomark | picomark lite | unified | turndown | node-html-markdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| wikipedia (336 kB) | 33 | 34 | 5.5 | 14 | 5.5 |
| mdn (179 kB) | 40 | 40 | 6.7 | 20 | 16 |
| github (405 kB) | 45 | 45 | 3.9 | 18 | 26 |
| nodedocs (1,109 kB) | 23 | 23 | 2.9 | 8.4 | skipped |
| hn (33 kB) | 31 | 31 | 4.6 | 7.7 | 17 |
| bbc (384 kB) | 55 | 54 | 12 | 39 | 18 |
| python (258 kB) | 23 † | 23 | 2.8 | 7.2 | 2.4 |
| spec-tables (255 kB) | 19 † | 18 | 2.3 | 6.6 | 0.26 |

</details>

## Setup

The benchmarks were measured on 2026-12-24 on an AMD Ryzen 7 9800X3D with Linux and Node.js v26.13.0. Each library ran several times, in a new process each time, and the results are medians. See the [benchmark's README](../bench/README.md) for the details, and to run it yourself.

[^md4x]: md4x's extensions, such as math and alerts, can't be turned off. In our tests, 30 of the 79 npm READMEs and 36 of the 67 Node.js docs pages looked different than with unified, mostly because it styles alerts and shows the backslash of escaped brackets.

[^tanstack-markdown]: tanstack-markdown supports only part of CommonMark and GFM, by design. In our tests, about half of the npm READMEs and 1 in 10 Node.js docs pages looked different than with unified.
