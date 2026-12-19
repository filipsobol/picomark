# Development guide

## Priorities

When priorities conflict, the higher one usually wins. A small gain in one isn't worth a large cost in another.

1. **Security:** linear time and limited output on any input, including generated and malicious input. Written Markdown must not turn text into live markup.
2. **Correctness:** pass all tests of the latest CommonMark and GFM specs. Where the specs are silent or ambiguous:
   - For GFM syntax, usually follow GitHub. Check with `gh api -X POST /markdown -F mode=gfm -F text=@-`.
   - Otherwise, follow what most parsers agree on (cmark-gfm/GitHub, commonmark.js, markdown-it, micromark/remark).
   - Without a clear majority, follow remark.
3. **Useful output that's compatible with unified:** follow remark, remark-rehype and rehype-remark for trees, HTML structure and written Markdown, but not where their result is worse for users. Output that looks different but renders the same is fine. Describe a difference in [compatibility.md](compatibility.md) only if users are likely to notice it. Sum up the rest in one sentence per category, and leave the details to the tests.
4. **Small, maintainable code:** worth small slowdowns and rare differences from unified. Prefer general solutions over case-by-case patches, platform APIs over hand-written code, and a minimal API. New options follow remark's naming (short camelCase booleans that default to `false`, `remark-stringify` option names).
5. **Speed and memory:** as fast and lean as possible in plain TypeScript, with no native code or WASM. Large losses need a very good reason.
6. **Few runtime dependencies:** use the platform first, and add a small, well-maintained package only when measurements justify it.

## Making changes

- **Checking other parsers:** compare with remark through `remark-rehype` and `rehype-stringify` with `allowDangerousHtml: true`, or raw HTML disappears from remark's output and the comparison is wrong. Try several shapes of an input, not only the one at the end of the document: a fix that matches GitHub and remark when nothing follows can still break a list when something does.
- **Differences from unified that aren't worth effort:** output that renders the same (attribute order, `<br />`, entity style, blank lines, extra escaping), positions or `spread` in rare cases, cases where remark doesn't follow the spec, and losses unified has too. Losses unified shares don't go in [compatibility.md](compatibility.md).
- **Changes that need care:** anything that changes what a page displays; links (it's better not to link than to link when we shouldn't); URLs (check the scheme before percent-encoding, as encoding can hide a scheme but never create one); Markdown the writer outputs, which must read back as the same tree and never turn text into live markup; and `markdownToHtml` output, which the benchmarks compare with unified's.
- **Recording differences:** each one goes into the named list its tests use (`REMARK_DIFFERENCES` in `packages/tests/node/tree.test.ts`, `differences` and `treeDifferences` in `packages/tests/fixtures/html-markdown-expected.ts`), and into compatibility.md only as priority 3 describes.
- **Security review:** changes to escaping, URLs, the Markdown writer, output limits, HTML parsing or plugin reads should get a separate security review. It tries hostile input, other parsers reading picomark's Markdown, and inputs of size n, 4n and 16n for linear time.
- **HTML → Markdown stability:** saving the Markdown again must not change it. `packages/tests/fixtures/round-trip.ts` checks this, and its list of unstable inputs must only shrink.
- **Changelog:** add every change users can notice (new features, changed output or behaviour, fixes, breaking changes) to the `## Unreleased` section at the top of [changelog.md](changelog.md), in a short line written for users. Refactors, tests and internal changes don't go there.

## Repository and package layout

| Package | Role | Runtime deps |
| --- | --- | --- |
| `@picomark/core` | All shared parsing, arena, plugin, and serialization logic. Not meant for direct use. | none |
| `@picomark/node` | Entry points for servers and tools (`.`, `./lite`, `./html`, `./html/lite`, `./compat`) using `parse5`. | `@picomark/core`, `parse5` |
| `@picomark/browser` | Browser entry points (`.`, `./lite`, `./html`, `./html/lite`, `./compat`) using native DOM APIs. | `@picomark/core` |
| `@picomark/plugin-math`, `@picomark/plugin-directives` | Extra Markdown syntax that users turn on with the `syntax` option. They use `@picomark/core/internal`, a private API described in `packages/core/src/common/syntax.ts`, so only first-party packages can add syntax. | `@picomark/core` |
| Other `@picomark/plugin-*` | First-party plugins, one per package. They work with both `@picomark/node` and `@picomark/browser`. | `@picomark/core` |
| `@picomark/vite` | Vite plugin that imports Markdown files. Also builds [picomark.dev](https://picomark.dev). | `@picomark/node`, `@picomark/plugin-toc` |
| `@picomark/tests` | Private test suite (CommonMark, GFM, trees, Markdown, HTML → Markdown, browser, pathological, fuzz). | — |
| `bench/` | Private benchmark suite (`picomark-bench`). | — |
| `docs/site/` | Private package (`picomark-docs`) that builds [picomark.dev](https://picomark.dev) from `docs/*.md`. | — |

A package that imports only types from another package still lists it in `dependencies`, not `devDependencies`: its published `.d.ts` files import it, and strict package managers (pnpm, Yarn PnP) don't resolve undeclared packages. Plugins depend on `@picomark/core` with `workspace:^`, so they can share one copy of it with `@picomark/node` or `@picomark/browser`.

Package READMEs use absolute URLs, as npm can't show relative links or images.

### Entry-point and bundle invariants

Enforced by `packages/tests/node/entries.test.ts`:

- Only `@picomark/node/html` and `@picomark/node/html/lite` may import `parse5`, and only `@picomark/node` may load the table of named character references.
- Other entry points must never pull in `parse5` or the HTML converter.
- `/lite` entry points must never pull in the tree arena, visitor walker, or Markdown serializer.
- Bundles of `/html/lite` must never include the plugin runner or the Markdown parser, and bundles of `/compat` the HTML renderer or the Markdown serializer. Without a bundler, they do load that code: core is built into few files, as each one adds to the startup time in Node.js.
- Module-level code in core must stay side-effect free, so bundlers can drop the unused functions of those files.

## Building and testing

Requires **Node 24+** and **pnpm**.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check   # format:check, lint, typecheck, test
pnpm check:packages   # after a build: publint and arethetypeswrong on each package
```

- **Direct TypeScript execution:** workspace packages resolve to `./src/*.ts` via the `@picomark/source` export condition (configured in `tsconfig.json` and `vitest.config.ts`, or `node --conditions=@picomark/source` for standalone scripts), so tests and type-checks don't require a build.
- **Node tests only:** `pnpm test:node`
- **Plugin tests** live in each plugin's `test/node/` and `test/browser/` folders.
- **Browser tests:** `browser/` folders run headless in Chromium and Firefox via Playwright. Install browsers once with `pnpm exec playwright install chromium firefox`.
- **Fuzzing:** `pnpm fuzz` runs long fuzz campaigns in `packages/tests/fuzz/`.
- **Mutation testing:** `pnpm mutate` runs StrykerJS on the security-related code (`stryker.config.mjs`), locally only. `--mutate` takes other files as one comma-separated list; all of `core` and `node` takes about 1.5 hours with 10 runners. Reports go to `scratch/stryker/`.
- **Oracle fixtures:** `pnpm --filter @picomark/tests generate` rewrites `packages/tests/fixtures/markdown.json` and `html-markdown.json` with remark-stringify's and rehype-remark's output.
- **Remark parity tests:** known differences from remark are listed in explicit, named sets (e.g., `REMARK_DIFFERENCES` in `packages/tests/node/tree.test.ts`), and each entry is asserted to still differ rather than skipped at runtime.
- **Linearity checks:** `packages/tests/node/pathological.test.ts` verifies linear time by comparing an input with one four times as long, not wall-clock thresholds.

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

[picomark.dev](https://picomark.dev) is a static site in `docs/site/`, built with Vite, Tailwind CSS and picomark itself from the workspace sources:

```sh
pnpm --filter picomark-docs dev
pnpm --filter picomark-docs build
```

- **Pages:** every `docs/*.md` file is a page and must be listed in `docs/site/src/navigation.ts`. Link to other files with relative paths, so the links also work on GitHub. The build turns them into site links and fails if a file doesn't exist.
- **Templates:** pages are filled into the `*.html` files in `docs/site/src/`. `{{name}}` is escaped, and `{{{name}}}` is inserted as it is. Colors come from `docs/site/src/style.css`, where each has a light and a dark value.
- **Playground:** its input is untrusted, as anyone can share a link to it. picomark runs in a worker with a time limit. The output is shown as text, or in an `<iframe sandbox>` that must never get `allow-scripts` or `allow-same-origin`. The content security policy in `docs/site/src/headers.ts` is the second layer. Changes to any of this need a security review.
- **Releases in the playground** are bundles in `docs/public/releases/`, added with each release.
- **Deployment:** Cloudflare Workers deploys the `release` branch to picomark.dev, and other branches to previews with the unreleased version in the playground.

## Performance work

### Rules for hot paths

These rules apply to `@picomark/core` and `@picomark/node` hot paths:

- **Write for the JIT:** keep call sites monomorphic, object shapes stable, functions small and inlinable, and use numeric enums/kinds instead of strings. Prefer shared free functions over class inheritance.
- **Native scans over JS character loops:** classify characters with lookup tables and skip plain runs with `indexOf` or sticky/`lastIndex` regexes. Native C++ scans run at full speed from the very first call, whereas JS loops run unoptimized during the first megabytes of a short-lived process. Keep rare branches out of large hot functions to avoid V8 deoptimization during warm-up.
- **Zero-copy input & lazy decoding:** operate directly on JS strings (not UTF-8 `Uint8Array`s) and compute line/column positions lazily from character offsets.
- **Avoid per-token allocation:** reuse typed-array storage across calls (trimming it after unusually large inputs), but keep arrays of strings/objects fresh per call so writing new strings into old-space arrays does not trigger V8 write barriers.
- **Detach long-lived slices:** strings that outlive a parse pass through `own()` (`packages/core/src/tree/mdast.ts`) so a short slice doesn't retain the entire input string in memory.
- **Prefer a single character class in hot searches:** V8 scans slower with alternatives such as `[…]|www\.`, so add them only for documents that need them (see `specialFor` in `inline-scan.ts`).
- **Skip empty work early:** a `for…of` over a usually empty array, run for each paragraph, costs several percent. Return before it.
- **Don't read output while building it:** `charCodeAt` on a concatenated string makes V8 join its pieces first.
- **Plugins can make linear code quadratic:** for example by reading the text or `children` of every ancestor. New ways to read the tree need a cache or a limit.
- **Regex safety:** never repeat a group without a bound (overflows V8's stack on megabyte inputs), never match trailing whitespace with `+$` (quadratic), and avoid the `m` flag (it also matches U+2028 and U+2029).

### Proving changes

Every hot-path optimization must be backed by measurements. Less code is worth small slowdowns (see [Priorities](#priorities)), so a small gain doesn't justify a lot of code.

1. Profile first (`--cpu-prof`, heap sampling, `--trace-deopt`).
2. Compare before/after builds alternating in the same process with an A/A control run for noise.
3. Verify that the output is byte-identical. Simplifications may change it, if it renders the same.
4. Measure the first render and short builds separately from warm speed. A change can improve one and hurt the other.
5. Check peak RSS, retained memory after GC, and allocated bytes per input byte at milestones (not peak growth on a repeated fixture, which mostly reflects V8 young-generation sizing).

## Code style

`oxfmt` (`.oxfmtrc.json`) and `oxlint` (`.oxlintrc.json`) enforce formatting, complexity, and nesting. Additional conventions:

- Disable a lint rule only when splitting code measurably hurts speed/memory or splits a stateful class, and always include the reason (`// oxlint-disable-next-line max-params -- …`).
- Construct modules in `packages/core/src/syntax/` take the parser or renderer as their first parameter and only reference core values inside function bodies (see `packages/core/src/syntax/shared.ts`).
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

- **In the repository:** follow an existing package of the same kind, including its README, license, tests and `package.json` fields. Give it the same version as the others, as the release workflow picks up every package in `packages/` except the tests. Add it to the changelog and to the docs that list packages: [plugins.md](plugins.md) for plugins, [migrating.md](migrating.md) if it replaces a unified plugin, and the [table above](#repository-and-package-layout) if it has a new role.
- **On npm, before its first release:** the release workflow can only publish packages that already exist on npm and trust it. Publish a small placeholder version by hand, set up the release workflow as the package's trusted publisher, and require two-factor authentication without bypass tokens. npm drops a trusted publisher that isn't used within two days, so do this right before the release.
- **After its first release:** deprecate the placeholder versions.
