# Development guide

## Priorities

When priorities conflict, the higher one usually wins. A small gain in one isn't worth a large cost in another.

1. **Security:** linear time and limited output on any input, including generated and malicious input. Written Markdown must not turn text into live markup.
2. **Correctness:** pass all tests of the latest CommonMark and GFM specs. Where the specs are silent or ambiguous:
   - For GFM syntax, usually follow GitHub. Check with `gh api -X POST /markdown -F mode=gfm -F text=@-`.
   - Otherwise, follow what most parsers agree on (cmark-gfm/GitHub, commonmark.js, markdown-it, micromark/remark).
   - Without a clear majority, follow remark.
3. **Useful output that's compatible with unified:** follow remark, `remark-rehype` and `rehype-remark` for trees, HTML structure and written Markdown, but not where their result is worse for users. Output that looks different but renders the same is fine. Add a difference to [compatibility.md](compatibility.md) only if it shows up in normal documents and users will notice it, for example because content is lost or tests that compare HTML as strings fail. Don't add edge cases or unusual input, even ones you just found or fixed: the page already says that a few unusual cases differ, and the tests cover the details.
4. **Small, maintainable code:** worth small slowdowns and rare differences from unified. Prefer general solutions over case-by-case patches, platform APIs over hand-written code, and a minimal API. New options follow remark's naming (short camelCase booleans that default to `false`, `remark-stringify` option names).
5. **Speed and memory:** as fast and lean as possible in plain TypeScript, with no native code or WASM. Large losses need a very good reason.
6. **Few runtime dependencies:** use the platform first, and add a small, well-maintained package only when measurements justify it.

## Making changes

- **Checking other parsers:** compare with remark through `remark-rehype` and `rehype-stringify`. Turn on `allowDangerousHtml`, or raw HTML disappears from remark's output and the comparison is wrong. Don't only test an input at the end of the document. Also try it with text after it and inside other blocks, such as lists and block quotes. A fix can match GitHub and remark at the end of the document and still break a list when more content follows.
- **Differences from unified that we don't fix:**
  - Output that renders the same, such as attribute order, `<br />`, entity style, blank lines and extra escaping.
  - Positions or `spread` in rare cases.
  - Cases where remark doesn't follow the spec.
- **Recording differences:** each one goes into the named list its tests use (`REMARK_DIFFERENCES` in `packages/tests/node/tree.test.ts`, `differences` and `treeDifferences` in `packages/tests/fixtures/html-markdown-expected.ts`), and into [compatibility.md](compatibility.md) only as priority 3 describes. Content that unified loses too isn't a difference, so it doesn't go in compatibility.md. Fix it if it's likely to happen in normal documents.
- **Take extra care with:**
  - Anything that changes what a page displays.
  - Links. It's better to miss a link than to create one where there shouldn't be one.
  - URLs. Check the scheme before percent-encoding: encoding can hide a scheme, but never create one.
  - Markdown that the writer outputs. It must read back as the same tree, and never turn text into live markup.
  - `markdownToHtml` output, as the benchmarks compare it with unified's.
- **Security review:** changes to escaping, URLs, the Markdown writer, output limits, HTML parsing or plugin reads need a separate security review. It tries hostile input, checks how other parsers read picomark's Markdown, and runs inputs of size n, 4n and 16n to check for linear time.
- **HTML → Markdown stability:** if an editor opens the Markdown as HTML and saves it again, the Markdown must not change. `packages/tests/fixtures/round-trip.ts` checks this, and its list of unstable inputs must only shrink.
- **Architecture docs:** if a change breaks something that an [architecture page](architecture.md) says, update the page.
- **Changelog:** add every change that users can notice, such as new features, changed output or behaviour, fixes and breaking changes. Write a short line for users in the `## Unreleased` section at the top of [changelog.md](changelog.md). Refactors, tests and internal changes don't go there.

## Repository and package layout

For how the code works and where to make a change, see [Architecture](architecture.md).

| Package | Role | Runtime deps |
| --- | --- | --- |
| `@picomark/core` | The code that all packages share. Not meant for direct use. | none |
| `@picomark/node` | picomark for servers and tools. | `@picomark/core`, `parse5` |
| `@picomark/browser` | picomark for browsers. | `@picomark/core` |
| `@picomark/plugin-math`, `@picomark/plugin-directives` | Extra Markdown syntax that users turn on with the `syntax` option. | `@picomark/core` |
| Other `@picomark/plugin-*` | First-party plugins, one per package. | `@picomark/core` |
| `@picomark/vite` | Vite plugin that imports Markdown files. Also builds [picomark.dev](https://picomark.dev). | `@picomark/node` |
| `@picomark/tests` | Private test suite (CommonMark, GFM, trees, Markdown, HTML → Markdown, browser, pathological, fuzz). | — |
| `bench/` | Private benchmark suite (`picomark-bench`). | — |
| `docs/site/` | Private package (`picomark-docs`) that builds [picomark.dev](https://picomark.dev) from `docs/*.md`. | — |

A package that imports only types from another package still lists it in `dependencies`, not `devDependencies`: its published `.d.ts` files import it, and strict package managers (pnpm, Yarn PnP) don't resolve undeclared packages. Plugins depend on `@picomark/core` with `workspace:^`, so they can share one copy of it with `@picomark/node` or `@picomark/browser`.

Package READMEs use absolute URLs, as npm can't show relative links or images.

What each entry point may load is in [Entry points](architecture-packages.md#entry-points).

## Building and testing

To build and test picomark, you need **Node 24+** and **pnpm**.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check   # format:check, lint, typecheck, test
pnpm check:packages   # after a build: publint and arethetypeswrong on each package
```

The [Tests](architecture-packages.md#tests) section of the architecture docs explains what each test suite checks.

- **Direct TypeScript execution:** workspace packages resolve to `./src/*.ts` via the `@picomark/source` export condition (configured in `tsconfig.json` and `vitest.config.ts`, or `node --conditions=@picomark/source` for standalone scripts), so tests and type-checks don't require a build.
- **Node tests only:** `pnpm test:node`
- **Plugin tests** live in each plugin's `test/node/` and `test/browser/` folders.
- **Browser tests:** `browser/` folders run headless in Chromium and Firefox via Playwright. Install browsers once with `pnpm exec playwright install chromium firefox`.
- **Fuzzing:** `pnpm fuzz` runs long fuzz campaigns in `packages/tests/fuzz/`.
- **Mutation testing:** `pnpm mutate` runs StrykerJS on the security-related code (`stryker.config.mjs`), locally only. `--mutate` takes other files as one comma-separated list; all of `core` and `node` takes about 1.5 hours with 10 runners. Reports go to `scratch/stryker/`.
- **Oracle fixtures:** `pnpm --filter @picomark/tests generate` rewrites `packages/tests/fixtures/markdown.json` and `html-markdown.json` with `remark-stringify`'s and `rehype-remark`'s output.

## Benchmarking

Benchmarks live in [bench/](../bench/README.md) and load the built `dist/` bundles, so run `pnpm build` first:

```sh
pnpm build
cd bench
pnpm bench
```

- Every timing run is wrapped in `flock ../scratch/bench.lock` to prevent concurrent runs.
- Absolute throughput varies 20–40% day to day, so compare ratios within a run rather than docs/s across days.
- Re-run the benchmarks only when benchmarked code in `core` or `node` changed. Comments, docs and renames don't need it. To measure a single change, see [Proving changes](#proving-changes).
- Regenerate [docs/benchmarks.md](benchmarks.md) and its charts in `docs/public/benchmarks/` from a saved JSONL run:
  ```sh
  node bench/report.mjs scratch/bench-runs/<run>.jsonl --write
  ```

## Website

The site in `docs/site/` uses picomark from the workspace sources:

```sh
pnpm --filter picomark-docs dev
pnpm --filter picomark-docs build
```

- **Pages:** every `docs/*.md` file and the READMEs of every plugin and of `@picomark/vite` are pages and must be listed in `docs/site/src/navigation.ts`. Link to other docs with relative paths, so the links also work on GitHub, and to those READMEs with GitHub URLs. The build turns both into site links and fails if a file doesn't exist. In READMEs, all links are full URLs.
- **Playground:** its input is untrusted, as anyone can share a link to it. picomark runs in a worker with a time limit. The output is shown as text, or in an `<iframe sandbox>` that must never get `allow-scripts` or `allow-same-origin`. The content security policy in `docs/site/src/headers.ts` is the second layer. Changes to any of this need a security review.
- **Dev server:** restart it after you add a page, or change `docs/site/vite.config.ts` or `docs/site/plugins/`. It reloads other changes by itself.

## Performance work

### Rules for hot paths

These rules apply to `@picomark/core` and `@picomark/node` hot paths:

- **Write for the JIT:** keep call sites monomorphic, object shapes stable, functions small and inlinable, and use numeric enums/kinds instead of strings. Prefer shared free functions over class inheritance.
- **Native scans over JS character loops:** classify characters with lookup tables and skip plain runs with `indexOf` or sticky/`lastIndex` regexes. Native C++ scans run at full speed from the very first call, whereas JS loops run unoptimized during the first megabytes of a short-lived process.
- **Avoid per-token allocation:** reuse typed-array storage across calls (trimming it after unusually large inputs), but keep arrays of strings and objects fresh per call.
- **Detach long-lived slices:** strings that outlive a parse pass through `own()` (`packages/core/src/tree/mdast.ts`) so a short slice doesn't retain the entire input string in memory.
- **Plugins can make linear code quadratic:** for example by reading the text or `children` of every ancestor. New ways to read the tree need a cache or a limit.
- **Regex safety:** never repeat a group without a bound (overflows V8's stack on megabyte inputs), never match trailing whitespace with `+$` (quadratic), and avoid the `m` flag (it also matches U+2028 and U+2029).

### Proving changes

Every hot-path optimization must be backed by measurements. Less code is worth small slowdowns (see [Priorities](#priorities)), so a small gain doesn't justify a lot of code.

1. Profile first (`--cpu-prof`, heap sampling, `--trace-deopt`).
2. Compare before/after builds alternating in the same process with an A/A control run for noise.
3. Verify that the output is byte-identical. Simplifications may change it, if it renders the same.
4. Measure the first render and short builds separately from warm speed. A change can improve one and hurt the other.
5. Check peak RSS, retained memory after GC, and allocated bytes per input byte at milestones.

## Code style

`oxfmt` (`.oxfmtrc.json`) and `oxlint` (`.oxlintrc.json`) enforce formatting, complexity, and nesting. Additional conventions:

- Disable a lint rule only when splitting code measurably hurts speed/memory or splits a stateful class, and always include the reason (`// oxlint-disable-next-line max-params -- …`).
- Files with code substantially copied or translated from another project start with a `Derived from X` header, and the project is credited in the `LICENSE` of the package that contains it. Following its behavior, or sharing a few lines, doesn't need either.
- Character codes live in `packages/core/src/common/chars.ts`, named after their Unicode name; other magic numbers are named where used.
- Use classes for stateful engines that reuse storage across calls, free functions for stateless logic, and no inheritance.
- Errors start with `picomark:`, state what is wrong, and format values with `describe()`. Internal errors name the function and node type.

### Comments

- Comment only what's easy to get wrong: security reasoning (escaping, limits, budgets, why input is rejected), spec or remark quirks matched on purpose, non-obvious invariants and ordering, and deliberate performance tricks.
- Don't restate the code or its names, narrate history, add section banners, or excuse a bug or workaround. Fix it or open an issue instead.
- Keep magic comments, such as `oxlint-disable…`, `@ts-expect-error`, Stryker markers, `// falls through`, `/* @__PURE__ */` and `/* @__NO_SIDE_EFFECTS__ */`, and the `Derived from` license headers.
- Every public export, its option fields and the plugin `ctx` get a short, plain `/** … */` doc comment that shows on hover: what it does, defaults and when it throws, with an example only where it helps, and no JSDoc tags such as `@param`.

## Releasing

All published packages share one version and are released together, even those that didn't change. Pushing a version tag starts the release workflow, which checks and packs the packages, waits for a maintainer's approval, publishes them to npm and creates the GitHub release from the changelog. Before tagging, the version must be set in every published package, the changelog must have a section for it, the playground must have a bundle of it, and CI must pass on `release`. [RELEASING.md](../.github/RELEASING.md) has the exact steps.

### Adding a package

To add a new package:

- **In the repository:** follow an existing package of the same kind, including its README, license, tests and `package.json` fields. Give it the same version as the others, as the release workflow picks up every package in `packages/` except the tests. Add it to the changelog and to the docs that list packages: [plugins.md](plugins.md) and `docs/site/src/navigation.ts` for plugins, [migrating.md](migrating.md) if it replaces a unified plugin, and the [table above](#repository-and-package-layout) if it has a new role.
- **On npm, before its first release:** the release workflow can only publish packages that already exist on npm and trust it. Publish a small placeholder version by hand, set up the release workflow as the package's trusted publisher, and require two-factor authentication without bypass tokens. npm drops a trusted publisher that isn't used within two days, so do this right before the release.
- **After its first release:** deprecate the placeholder versions.
