# picomark benchmarks

On Linux with Node 24+ and pnpm, run from the project root:

```sh
pnpm install --frozen-lockfile
pnpm build
cd bench
pnpm bench
```

`pnpm bench build chat` runs only the named workloads: `build`, `cold-start`, `chat` and `equivalence` on the [corpus](#corpus), then the fixture suites (`plugins-light`, `plugins-heavy`, `markdown-output`, `html-markdown`), then the untimed `footprint`. `--rounds n` (2 or more) overrides every round count, for quick development runs. `pnpm footprint` prints only the [footprint report](#footprint). The picomark contenders load the packages' `dist/` (`@picomark/node`'s), so rebuild after changing the parser.

`pnpm bench` takes `../scratch/bench.lock` before starting. Wrap direct runs of the sample scripts in the same `flock`. Sätteri and md4x use their prebuilt Linux x64 GNU binaries. A full run takes about 14 minutes on a Ryzen 7 9800X3D.

[docs/benchmarks.md](../docs/benchmarks.md) is generated from a run: `node report.mjs <run.jsonl> --write` writes it, and its charts to `docs/public/benchmarks/`, replacing the charts there. Without `--write` it prints the Markdown.

The charts are Mermaid bar charts rendered to SVG with [Pele](https://github.com/obsidianmd/pele) and shown as images: GitHub's own Mermaid rendering draws bars from a few pixels left of the 0 tick, so short bars look too long. `report.mjs` measures labels generously, so long ones aren't cut off in wider fonts, adds a white background, so the charts are legible in dark mode, and makes the labels of picomark's bars (every label starting with "picomark") bold and the bars orange. Pele picks the value axis.

## Protocol

- Each contender gets a fresh Node process per round, and rounds alternate forward and reverse order. Nothing is pinned or garbage-collected during timing.
- The report shows the median of each measure across rounds, and ratios between those medians. The detail tables mark a value with † when its coefficient of variation across rounds is above 5%.
- Every run writes raw JSONL to `../scratch/bench-runs/`, then prints the report. The first line records the CPU, its physical cores, the CPUs the process may run on, the CPU governor, the kernel, the Node version, the installed version of every dependency and picomark's commit (`-dirty` with uncommitted changes).
- Run on Linux. Don't pin, or pin every contender to the same 4 or more physical cores with `taskset -c <cores> pnpm bench`. Never pin to a single CPU: V8 compiles and collects garbage on background threads, and one CPU cut picomark's build speed by about 3×.

## Corpus

The corpus workloads run on two corpora, each pinned in `lib/corpus.mjs`. `run.mjs` (or `node lib/corpus.mjs` on its own) downloads what's missing into the git-ignored `../scratch/corpus-cache/` and checks it. Nothing from either corpus is committed.

- `node` (Node.js docs): `doc/api` of nodejs/node at tag v24.11.1 (commit `18aefb2`, MIT), 67 files, 3.9 MB. Every `.md` file in the folder counts, including index pages. The download is a shallow, blobless, sparse git clone: the commit's tree listings, the root `.gitattributes` and `.gitignore` that git reads at checkout, and the Markdown files in the docs folder. It needs git 2.35 or later (`sparse-checkout --no-cone`), takes about 6 s and downloads 2.2 MB. The run then checks that the checkout is the pinned commit with no local changes; git's object hashes cover the content.
- `npm-readmes` (npm READMEs): the READMEs of 79 npm packages at pinned versions, 2.4 MB. It's held out: picomark was never tuned on it. Each README is downloaded from jsDelivr (`https://cdn.jsdelivr.net/npm/<name>@<version>/<file>`) with a generic User-Agent and checked against our sha256 of the file; a mismatch stops the run.

The npm packages were chosen by these rules, without looking at how any library handles their READMEs: a README of at least 9 kB, at least a million downloads a week, a version published in 2025 or later and at least 3 days old, and a mix of servers, clients, databases, command-line tools, build tools, UI libraries and SDKs. Nothing that picomark, the benchmark or a contender depends on (nothing in `pnpm-lock.yaml`), nothing Markdown-related, and nothing unmaintained.

Each README is under its package's license. They're only read as benchmark input, never committed or redistributed.

To refresh the READMEs, change the versions in `NPM_READMES`, check each README's file name in jsDelivr's file list (`https://data.jsdelivr.com/v1/packages/npm/<name>@<version>`), delete `../scratch/corpus-cache/npm-readmes/` and run `node lib/corpus.mjs`. Each sha256 mismatch error shows the new hash; review the file and pin the hash.

## Workloads

The corpus workloads use the Markdown → HTML contenders in `lib/contenders.mjs` (`markdown`), with GFM on (see the [feature table](#features)). Every contender uses its fastest documented setup; `lib/contenders.mjs` cites the source above each one.

- **Static build** (`build`): a fresh process reads a corpus, imports the contender, then renders every file once, in an order shuffled with the round as the seed (the same for every contender in a round). The report shows the total time, import included, and the import time alone in the details.
- **Cold start** (`cold-start`): import plus the first render of each corpus's median-sized file, in 20 fresh processes. Timestamps come from inside the process; Node's own boot is reported once. The build's import times, which come after reading the corpus, can be lower than the cold start's.
- **Steady state** ("Long-running server" in the report): the same process then repeats the order for 500 ms of warmup and 1,500 ms of timing. The report shows the time per full pass of the corpus, and MB/s in the details. The raw results also record V8's allocated bytes (`total_allocated_bytes`, Node 26 or later), a diagnostic for A/B runs of picomark and the JS libraries; the report doesn't show them.
- **Memory**: from the build process, peak RSS (`VmHWM`) of the whole process up to the end of the build, and retained memory: RSS after two forced GCs minus RSS before the import. RSS is the only measure that sees Sätteri's and md4x's native heaps.
- **Chat streaming** (`chat`): each message is re-rendered after every chunk, in a fresh process per contender and round. Messages are the `chat` fixture, streamed first (cold), then 20 sections of 0.5–8 kB cut at `##` and `###` headings (warm), 10 evenly spaced through each corpus (`lib/chat.mjs`). Chunks are 3–20 characters, seeded per round: a guess at what streaming APIs and UIs deliver, not a recorded stream. The report shows the first message's total time, the time per warm message, the average time per update and the slowest 1% of updates (p99). Every library except Comark, including picomark, Sätteri and md4x, re-renders the whole text with its one-shot API (picomark has no streaming API yet). Comark uses its documented streaming mode: a `createSerializedMarkdownParser` per message, called with `streaming: true`, which reuses stable nodes from the previous parse. Its auto-close of unterminated syntax is off, as in the other workloads, since the other contenders do no such work; `check.mjs` checks that its last streamed render equals one-shot Comark's. TanStack Markdown's streaming renderer (`createStreamingHtmlRenderer`) re-renders the whole text too, except for a message that is a single open code fence, and always does once options are passed, so it runs its one-shot API. So the workload measures the cost per call on small, growing inputs, plus JIT warm-up in the first message (native code needs none), not streaming support. md4x has no incremental mode either: its `heal` option only closes unterminated syntax before a full render, so it's off. For a smooth display, an update has to fit in a 16 ms frame at 60 fps.
- **Output equivalence** (`equivalence`, untimed): each contender's HTML against unified's on every corpus file and the `small`, `medium`, `gfm` and `chat` fixtures, with the same settings. Outputs are compared as parse5 trees: whitespace outside `pre` is collapsed and trimmed, attributes are compared regardless of order, class tokens are sorted, `style="text-align: x"` counts as `align="x"` and an attribute whose value is its own name (`disabled="disabled"`) as an empty one. Differing children are aligned by tag, and each difference is counted under a class such as "`<s>` instead of `<del>` in `<p>`" or "`<p>` wrapper missing in `<li>`". The raw results keep every contender's counts and difference classes as an internal check; the report shows only picomark's count.

Corpus workloads run 10 rounds (cold start 20), the fixture suites below 4.

Imports load each library from `node_modules` unbundled, as a script run with `node` does. That penalizes libraries made of many files, such as unified with its plugins; a bundled command-line tool or serverless function loads them faster.

## Features

What each contender renders in the corpus workloads. "Plugin" means a separate package.

| Contender | Tables, strikethrough, task lists | Footnotes | Literal autolinks | Raw HTML | Heading IDs | Frontmatter |
| --- | --- | --- | --- | --- | --- | --- |
| picomark, picomark-lite | yes | yes | yes | yes | no | YAML and TOML, left out of the HTML |
| satteri | yes | yes | yes | yes | no | off |
| md4x | yes | yes | yes, with gaps ([below](#tanstack-markdown-and-md4x-coverage)) | yes | off | YAML, left out of the HTML |
| markdown-exit | built in, task lists by plugin | plugin | `linkify` (leaves `www.example.com` unlinked in `gfm`) | yes | no | no |
| markdown-it | built in, task lists by plugin | plugin | `linkify` (leaves `www.example.com` unlinked in `gfm`) | yes | no | no |
| marked | yes | plugin | yes | yes | no | no |
| comark | yes, task lists by plugin | plugin | plugin (leaves `www.example.com` unlinked in `gfm`) | plugin | off | not registered |
| tanstack-markdown | yes | yes | `http(s)://`, bare and `<…>`, by extension (no `www.` or email) | `allowHtml` | off | YAML, left out of the HTML |
| unified | remark-gfm | remark-gfm | remark-gfm | `allowDangerousHtml` | no | no |

The `equivalence` workload's raw results show where each contender's output differs from unified's.

Raw HTML is on wherever it's configurable, and every GFM part is on, with plugins where a contender needs them: that's the same work for everyone. Markdown-it and markdown-exit use `linkify` with `fuzzyLink: false`, as GFM doesn't link a bare `example.com`, and `markdown-it-footnote` and `@mdit/plugin-tasklist` with disabled checkboxes and no label wrappers, as unified's task lists are. Marked uses `marked-footnote` and its built-in GFM task lists. Comark uses its lighter entry points, `createMarkdownParser` from `comark/core` and `renderHtmlFromDocument` from `comark/render/html`, with only the plugins it needs (task lists, components, which footnote references need, footnotes, HTML with Markdown inside HTML blocks off, as in CommonMark, and linkify), and without heading IDs. `comark/core` doesn't auto-close unterminated syntax or add the main entry's default `security()` sanitizing, neither of which the other contenders do. TanStack Markdown uses `renderHtml` with `allowHtml`, its `autolinksExtension` for bare and `<…>` URLs (it has no `www.` or email autolinks) and heading IDs off. It supports only part of CommonMark and GFM; see [below](#tanstack-markdown-and-md4x-coverage). md4x uses the native addon with `renderToHtml(source)`, after `init()`, so that loading the addon counts as import time, as it does for Sätteri; its WebAssembly build is only in the [footprint](#footprint). md4x has no options for syntax, so its extensions stay on: math, alerts, `==highlight==`, inline attributes and component syntax. unified uses its frozen, synchronous processor, which skips per-call freezing and promises.

`picomark` is plain `markdownToHtml(source)` from `@picomark/node`. `picomark-lite` is the same call from `@picomark/node/lite`, which leaves out document plugins and the other functions, with byte-identical output. `picomark-compat` is what a unified user gets by swapping the parser: unified with `@picomark/node/compat` in place of remark-parse and remark-gfm, then remark-rehype and rehype-stringify with the same options as `unified`, and byte-identical output. It's the fair comparison for someone who keeps their unified pipeline: same work, same output, only the parser differs.

Every string result (HTML or Markdown) is passed to `Buffer.byteLength`, in every workload. On Node 26 this flattens V8 rope strings as needed and measures UTF-8 length without creating a UTF-8 buffer.

### TanStack Markdown and md4x coverage

The report marks TanStack Markdown with `*`, because it supports only part of CommonMark and GFM, and md4x with `‡`, because its extensions can't be turned off and it handles some autolinks and empty table cells differently. This was a one-off check, not part of `pnpm bench`: @tanstack/markdown 1.2.1 and md4x 0.0.30 with the setup above, against the CommonMark 0.31.2 spec. The file counts come from a manual classification of visible differences from unified and picomark, and can be off by a file or two.

| Library | npm READMEs that render differently | Node.js docs that render differently | CommonMark spec examples passed |
| --- | ---: | ---: | ---: |
| tanstack-markdown | 37 of 79 | 7 of 67 | 410 of 652 |
| md4x | 30 of 79 | 36 of 67 | 649 of 652 |
| marked | 1 of 79 | 0 of 67 | 645 of 652 |
| markdown-it | 3 of 79 | 3 of 67 | 648 of 652 |

The main causes for TanStack Markdown: entities such as `&nbsp;` shown as text, a line starting with an HTML tag keeping the rest of the line raw, no email autolinks, indented code and setext headings rendered as paragraphs, two-space hard breaks dropped, and adjacent block quotes merged. It also leaves `www.` addresses unlinked, as markdown-it, markdown-exit and Comark do in this setup; missing email autolinks are TanStack's alone.

The three CommonMark examples md4x fails expect no autolinks, so GFM accounts for them. The main causes for its different pages:

- GitHub alerts (`> [!NOTE]`) get a title and classes. They're the only difference in 19 of the 30 npm READMEs.
- Text in braces is output unparsed: all 36 Node.js docs pages show the backslash of types such as `{string\[]}`. Braces right after an inline element, as in `` `x`{number} ``, are read as its attributes, so their text disappears.
- Literal autolinks keep a sentence's final period after a path or query (`http://example.com/a.`, but not `http://example.com.`), stop at a comma in the query, and leave out `http://localhost:8000` and email addresses in quotes or escaped angle brackets.
- Empty table cells written as `||` are dropped, which shifts the rest of the row.
- `$…$` becomes math and `:name[…]` a component.

Its footnotes also lack unified's heading and accessibility attributes, and its task lists lack a class; those aren't counted as visible.

## Fixture suites

The fixture suites measure warm throughput on fixed inputs, for the paths the corpus workloads don't cover. Each fixture runs four rounds. Process startup, imports, parser setup and fixture I/O are outside the timed region.

- **Warm throughput:** MB/s, the bytes of all timed conversions divided by their total time. Each fixture has a document count in `lib/fixtures.mjs`; small runs 30,000 documents so its timed batch lasts about 100 ms for picomark and 60 ms for Sätteri. Each timed batch is also capped at 500 ms (`BUDGET_MS` in `run.mjs`), so slower contenders such as unified time fewer documents than the count, with at least 3: a process warms up for half the count, rounded up, or for 500 ms (at least 2 documents), then sizes the timed batch to 500 ms at the rate it saw. Against the full count, a 250 ms warmup measured unified about 6% slower on medium and 500 ms about 2–3% slower, so capped contenders may read a few percent low. Contenders whose full batch would take about 300 ms or more are capped too, because the warmup's rate includes the slower calls before the code is optimized. The report shows MB/s per input and contender, and a chart of each contender's median across inputs.
- **Raw results only:** the time of the first conversion, and the Linux process high-water mark (`VmHWM` in `/proc/self/status`) before the first call and after the timed batch. The report leaves them out: peak memory on a repeated fixture mostly shows whether V8's young generation settled at 32 or 64 MiB, and the static build measures memory instead.

### Suites

All suites run the same contender process model. Each suite lists its fixtures in `lib/contenders.mjs`.

- `plugins-light`: Markdown → HTML through a plugin that changes headings, GFM on, on small, medium and chat.
- `plugins-heavy`: the same, through a plugin that visits every node.
- `markdown-output`: Markdown → Markdown (parse, then serialize), on small, medium, gfm, large and chat.
- `html-markdown`: HTML → Markdown, on the cached [web pages](#web-pages).

#### Plugins

`plugins-light` runs one mdast plugin that moves every heading one level deeper (6 stays 6), with GFM on. Contenders are picomark, Sätteri and unified (remark-parse, remark-gfm, remark-rehype and rehype-stringify with `allowDangerousHtml`), with the same settings as for the corpus workloads. md4x isn't one: it has no plugins, and no way to render a changed tree from `parseAST` to HTML. picomark and Sätteri use a `heading` visitor that sets `depth` through the context; unified uses `visit(tree, "heading", …)` from `unist-util-visit`.

`plugins-heavy` runs one mdast plugin that visits every node except the root and increments a counter, without changing the output. Contenders and settings are the same as for `plugins-light`. picomark and Sätteri use the same plugin object, with a visitor for each of the 24 mdast node types the fixtures can contain (`COUNTED_TYPES` in `lib/contenders.mjs`), since neither has a visitor for every node; Sätteri has no `root` visitor, so the root isn't counted. unified uses `visit(tree, …)` from `unist-util-visit` without a test, then subtracts the root. `check.mjs` checks that all three count the same nodes on each fixture.

#### Markdown output

`markdown-output` runs picomark `markdownToMarkdown(source)` against unified with remark-parse, remark-gfm, remark-frontmatter (`yaml`, `toml`) and remark-stringify, frozen and sync. Comark parses with the same plugins as for the corpus workloads and writes with `renderMarkdown`, in its own fixed style. md4x's `renderToMarkdown` is left out, because it drops frontmatter and HTML tags.

#### HTML → Markdown

`html-markdown` runs picomark `htmlToMarkdown(html)`, from `@picomark/node/html` and, as `picomark-lite`, from `@picomark/node/html/lite`, against unified with rehype-parse, rehype-remark, remark-gfm and remark-stringify (frozen, sync, default options), [turndown](https://github.com/mixmark-io/turndown) and [node-html-markdown](https://github.com/crosstype/node-html-markdown). Turndown uses ATX headings and fenced code, as remark-stringify does, and removes `script` and `style`, whose text it otherwise keeps. node-html-markdown uses one `NodeHtmlMarkdown` instance with default options. Turndown and node-html-markdown are speed only: their Markdown style and what they convert differ from remark's. For example, turndown without its GFM plugin writes tables, task lists and strikethrough as plain text.

Its inputs are the cached web pages. node-html-markdown skips the Node.js docs page: it takes about 28 s per conversion, so even at the minimum of 2 warmup and 3 timed documents over four rounds, it alone would add about 11 minutes. The skips are listed per suite in `lib/contenders.mjs` (`skip`), and the results show each one as a row with its reason.

#### Web pages

`node lib/pages.mjs` downloads pinned versions of eight web pages into the git-ignored `scratch/pages-cache/`: Wikipedia by revision, the others as Internet Archive snapshots in their original bytes. The list and URLs are in `lib/pages.mjs`. The pages are never committed, and `html-markdown` skips the ones that aren't cached.

## Footprint

The `footprint` workload (or `pnpm footprint` on its own) reports, per Markdown → HTML contender, the packages a user installs, the install size and the bundle size. Nothing is timed. The report charts the GFM bundle size of the browser entries (without Sätteri, whose bundle leaves out its WebAssembly; md4x's bundle is its browser entry, which inlines its WebAssembly, unlike the native addon in the timed workloads) and the install size and package count (with GFM, optional peers excluded) of each package, with the full tables below. A second bundle chart covers setups that convert both ways, as an editor does: one bundle with a GFM Markdown → HTML function and an HTML → Markdown function. picomark uses `@picomark/browser` and `@picomark/browser/html`, or their `/lite` and `/html/lite` entries, unified its two pipelines, and marked and markdown-it are paired with turndown and `turndown-plugin-gfm`, which turndown needs for tables, task lists and strikethrough (its last release, 1.0.2, is from 2018). turndown and `@picomark/browser/html` use the browser's own HTML parser, while unified bundles its own (`rehype-parse`). The HTML → Markdown table has no chart: its picomark entries are for different platforms, and the other converters' Markdown differs from remark-stringify's.

- **Packages:** the library's own packages plus everything in their resolved dependency tree, read from the installed pnpm tree in `bench/node_modules` (each package's siblings in its virtual store directory are its dependencies). The count includes the library's own packages. picomark's packages are workspace packages, linked from `packages/`, so their dependencies come from their `package.json`. Optional dependencies count when installed, such as Sätteri's Linux x64 binary package, because package managers install them by default. Optional peer dependencies (`peerDependenciesMeta`) don't count, because npm, pnpm and Yarn don't install them by default; for example, `@mdit/plugin-tasklist` lists markdown-it as one, so markdown-exit's setup doesn't count markdown-it.
- **Install size:** all files in the GFM setup's packages. md4x ships the binaries of all nine platforms and its WebAssembly in one package, so every user installs them all; the native binary column counts only the one for this platform. For picomark's packages, what they publish: `dist/` and `package.json`.
- **Bundle size:** a minimal ES module that creates the converter and exports a render function, bundled with Rolldown (`platform: "browser"`, minified), then gzipped at level 9. picomark's entry is `markdownToHtml`, from `@picomark/node` and `@picomark/browser`, which bring plugin support along, and from their `/lite` entries, which don't. The core column has no extensions; the GFM column uses the same plugins as the corpus workloads. The both-ways entries export `markdownToHtml` and `htmlToMarkdown` from one module. Sätteri's bundle is only its JavaScript glue: the native binary (or its separate WebAssembly package in browsers) is reported apart.

A second table does the same for the `html-markdown` contenders with their suite settings. picomark's entry is `htmlToMarkdown`, from `@picomark/node/html` (parse5) and `@picomark/browser/html` (the browser's `DOMParser`), and from their `/html/lite` entries, which leave out plugin support.

## Equal work

The `equivalence` workload compares every contender's HTML with unified's on 150 inputs (both corpora and four fixtures) on every run. `check.mjs` also checks, on the fixture suites' inputs, that `picomark-lite` and `picomark`, and `picomark-compat` and `unified`, give byte-identical HTML on `gfm`, that `picomark-lite` and `picomark` give byte-identical Markdown in `html-markdown`, and that picomark's `markdownToMarkdown` gives the same Markdown as unified. It also checks that every Markdown → HTML contender renders the `gfm` fixture's 48 task checkboxes (24 checked) and 24 footnote references. For known differences (`DIFFERENT` in `check.mjs`), the outputs must still differ instead: `medium` and `large` in `markdown-output`, and all web pages in `html-markdown`. It collects all failures and lists them at the end.

## Fixtures

- `small`: excerpt from the [Marked README](https://github.com/markedjs/marked/blob/393e1dc2acc2f8a28a0a685d51ef0838327fec86/README.md) (MIT).
- `medium`: [cmark-gfm README](https://github.com/github/cmark-gfm/blob/7fe8904ee31fa24b772ae565c4908b1394850de6/README.md), [comparison](https://github.com/github/cmark-gfm/blob/7fe8904ee31fa24b772ae565c4908b1394850de6/why-cmark-and-not-x.md) and [benchmarks](https://github.com/github/cmark-gfm/blob/7fe8904ee31fa24b772ae565c4908b1394850de6/benchmarks.md) (BSD-2-Clause). `large` repeats `medium` 50 times with separators.
- `gfm`: adapted from the [remark-gfm README example](https://github.com/remarkjs/remark-gfm/blob/109972e8a773bf5dac1d6d2da0776557f36971aa/readme.md#use) (MIT). It adds a table row, uses double tildes and repeats the example with distinct footnotes.
- `chat`: an original chat transcript, the first message in the chat workload.

License notices are in `fixtures/`.

## Add a contender

Add a loader to `markdown` (for the corpus workloads) or to a suite's contender object in `lib/contenders.mjs`. Import and configure the implementation inside the loader and return a function taking one source string and returning the output string; async converters are awaited serially. The runner discovers entries automatically. Add each new contender to `CONTENDERS` in `report.mjs` with its display name, npm package and a short description. The chat workload runs every `streaming` contender, which wraps the `markdown` ones (Comark's uses its streaming mode). A new suite needs an entry in `suites` with its fixtures, an entry in `SUITES` in `report.mjs` with its heading and introduction, and optionally a `skip` map of fixtures a contender doesn't run, with the reason. A new Markdown → HTML contender also goes through the checks under [Equal work](#equal-work): the `gfm` feature check, the `equivalence` workload, and, for a contender with a streaming mode, a streamed-versus-one-shot check like Comark's. A suite contender that should match unified goes in `IDENTICAL` in `check.mjs`, with documented exceptions in `DIFFERENT`.

Run `flock ../scratch/bench.lock node check.mjs` for an untimed smoke check on the same inputs. It checks that contenders listed as identical in `check.mjs` produce the same output, and prints hashes of the outputs. Compare hashes for before/after implementations, not across libraries with intentionally different output.

[Results](../docs/benchmarks.md).
