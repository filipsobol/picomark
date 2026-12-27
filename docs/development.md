# Development guide

## Priorities

When priorities conflict, the higher one usually wins. A small gain in one isn't worth a large cost in another.

1. **Security:** any input, even a malicious one, must take linear time and have limited output. When picomark writes Markdown, text must not turn into live markup.
2. **Correctness:** pass all tests of the latest CommonMark and GFM specs. Where the specs are silent or ambiguous:
   - For GFM syntax, usually follow GitHub. Check with `gh api -X POST /markdown -F mode=gfm -F text=@-`.
   - Otherwise, follow what most parsers agree on (cmark-gfm/GitHub, commonmark.js, markdown-it, micromark/remark).
   - Without a clear majority, follow remark.
3. **Useful output that's compatible with unified:** follow remark, `remark-rehype` and `rehype-remark` for trees, HTML structure and written Markdown, but not where their result is worse for users. Output that looks different but renders the same is fine. Add a difference to [compatibility.md](compatibility.md) only if it shows up in normal documents and users will notice it, for example because content is lost or tests that compare HTML as strings fail. Don't add edge cases or unusual input, even ones you just found or fixed: the page already says that a few unusual cases differ, and the tests cover the details.
4. **Small, maintainable code:** worth small slowdowns and rare differences from unified. Prefer general solutions over case-by-case patches, platform APIs over hand-written code, and a minimal API. New options follow remark's naming (short camelCase booleans that default to `false`, `remark-stringify` option names).
5. **Speed and memory:** as fast and lean as possible in plain TypeScript, with no native code or WASM. Large losses need a very good reason.
6. **Few runtime dependencies:** use the platform first, and add a small, well-maintained package only when measurements justify it.

## Making changes

- **Checking other parsers:** compare with remark through `remark-rehype` and `rehype-stringify`. Turn on `allowDangerousHtml` in both. Otherwise, raw HTML disappears from remark's output and shows as text in picomark's. Don't only test an input at the end of the document. Also try it with text after it and inside other blocks, such as lists and block quotes. A fix can match GitHub and remark at the end of the document and still break a list when more content follows.
- **Bugs in other parsers:** if GitHub and remark read picomark's Markdown correctly but another parser doesn't, don't work around it, unless it affects normal documents and the fix is tiny.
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
- **Security review:** changes to escaping, URLs, the Markdown writer, output limits, HTML parsing or plugin reads need a separate security review. It tries hostile input, checks how GitHub and remark read picomark's Markdown, and runs inputs of size n, 4n and 16n to check for linear time.
- **HTML → Markdown stability:** if an editor opens the Markdown as HTML and saves it again, the Markdown must not change. `packages/tests/fixtures/round-trip.ts` checks this, and its list of unstable inputs must only shrink.
- **Architecture docs:** if a change breaks something that an [architecture page](architecture.md) says, update the page.
- **Changelog:** add every change that users can notice, such as new features, changed output or behaviour, fixes and breaking changes. Write a short line for users in the `## Unreleased` section at the top of [changelog.md](changelog.md). If there's no such section, as after a release, add it above the latest version. Refactors, tests and internal changes don't go there.

## Repository and package layout

For how the code works and where to make a change, see [Architecture](architecture.md).

| Package | Role | Runtime deps |
| --- | --- | --- |
| `@picomark/core` | The code that all packages share. Not meant for direct use. | none |
| `@picomark/node` | picomark for servers and tools. | `@picomark/core`, `parse5` |
| `@picomark/browser` | picomark for browsers. | `@picomark/core` |
| `@picomark/plugin-math`, `@picomark/plugin-directives`, `@picomark/plugin-cjk` | Extra Markdown syntax that users turn on with the `syntax` option. | `@picomark/core` |
| Other `@picomark/plugin-*` | Ready-made document plugins, one per package. | `@picomark/core`. `plugin-toc` also needs `@picomark/plugin-heading-ids`. |
| `@picomark/vite` | Vite plugin that imports Markdown files. Also builds [picomark.dev](https://picomark.dev). | `@picomark/node` |
| `@picomark/eslint-parser` | Parser for `@eslint/markdown`. | `@picomark/node`, `@picomark/plugin-math` |
| `@picomark/tests` | Private test suite. | — |
| `bench/` | Private benchmarks. | — |
| `docs/site/` | Private package that builds [picomark.dev](https://picomark.dev) from `docs/*.md`. | — |

If a package imports only types from another package, still list that package in `dependencies`, not in `devDependencies`. The published `.d.ts` files import it, so users need it installed too.

Packages depend on each other with `workspace:*`, which publishes the exact version. Internal code can change in any release, so all packages must have the same version, and then they also share one copy of `@picomark/core`. Dependencies from outside this repository can use `^`.

Package READMEs use absolute URLs, as npm can't show relative links or images.

The [Entry points](architecture-packages.md#entry-points) section of the architecture docs lists what each entry point may load.

## Building and testing

To build and test picomark, you need **Node 24+** and **pnpm**.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check   # format:check, lint, typecheck, test
pnpm check:packages   # after a build: publint and arethetypeswrong on each package
```

The [Tests](architecture-packages.md#tests) section of the architecture docs explains what each test suite checks.

- **No build needed for tests:** tests and type checks use the TypeScript sources of all packages. To use the sources in your own script, run it with `node --conditions=@picomark/source`. Without this flag, the script loads the last build.
- **Node tests only:** `pnpm test:node` runs all of them except the slow ones that check for linear time. `pnpm test:pathological` runs those.
- **Plugin tests** are in each plugin's `test/node/` and `test/browser/` folders.
- **Browser tests** are in `browser/` folders, and run in Chromium and Firefox. Install the browsers once with `pnpm exec playwright install chromium firefox`.
- **Fuzzing:** `pnpm fuzz` checks picomark with many more random documents than `pnpm test` does.
- **Mutation testing:** `pnpm mutate` makes small changes to the security-related code, and reports the changes that no test notices. It's slow and doesn't run on CI.
- **Expected output from unified:** the tests compare picomark with saved output of `remark-stringify` and `rehype-remark`. After you add a test case or update these packages, run `pnpm --filter @picomark/tests generate` to save their output again.

## Benchmarking

Benchmarks live in [bench/](../bench/README.md) and load the built `dist/` bundles, so run `pnpm build` first:

```sh
pnpm build
cd bench
pnpm bench
```

- Never run two benchmarks at the same time, as they slow each other down. `pnpm bench` waits for a lock. If you run a benchmark script directly, start it with `flock ../scratch/bench.lock`.
- Only compare numbers from the same run. The speed of the same code can differ by 20–40% from day to day.
- Run the benchmarks again only after changes to code that they measure, not after changes to comments, docs or names. To measure a single change, see [Proving changes](#proving-changes).
- Don't edit [docs/benchmarks.md](benchmarks.md) or its charts by hand. Generate them from a saved run, from the root of the repository:
  ```sh
  node bench/report.mjs scratch/bench-runs/<run>.jsonl --write
  ```

## Website

The site in `docs/site/` uses picomark from the workspace sources:

```sh
pnpm --filter picomark-docs dev
pnpm --filter picomark-docs build
```

- **Pages:** every `docs/*.md` file and the READMEs of all packages except `@picomark/core`, `@picomark/node` and `@picomark/browser` are pages and must be listed in `docs/site/src/navigation.ts`. Link to other docs with relative paths, so the links also work on GitHub, and to those READMEs with GitHub URLs. The build turns both into site links and fails if a file doesn't exist.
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

`oxfmt` and `oxlint` check the formatting, and how long and complex the code is. ESLint checks the Markdown files, with our own `@picomark/eslint-parser`. These rules aren't checked automatically:

- Disable a limit on length or complexity only when splitting the code would measurably hurt speed or memory, or break up a class with shared state. When you disable any lint rule, give the reason: `// oxlint-disable-next-line max-params -- …`.
- If much of a file is copied or translated from another project, start the file with a `Derived from X` comment, and credit the project in the `LICENSE` of the package. Code that only behaves the same, or shares a few lines, needs neither.
- Character codes live in `packages/core/src/common/chars.ts`, and use their Unicode names. Give other numbers with a special meaning a name in the file that uses them.
- Use a class only for code that keeps state, such as the parsers and writers. Use plain functions for everything else, and no inheritance.
- Use `#name` for class members that only their own class uses, not TypeScript's `private`.
- Errors start with `picomark:`, state what is wrong, and format values with `describe()`. Internal errors name the function and node type.

### Comments

- Comment only what's easy to get wrong: security, odd behavior of the specs or remark that we match on purpose, assumptions that other code relies on, code that must run in a certain order, and performance tricks.
- Don't repeat what the code says, and don't describe how it used to work. Don't use a comment to excuse a bug: fix the bug or open an issue.
- Keep comments that tools read, such as `oxlint-disable…` and `/* @__PURE__ */`, and the `Derived from` comments.
- Give every public export, option and `ctx` method a short `/** … */` comment, which editors show on hover. Say what it does, its default and when it throws. Add an example only where it helps, and don't use JSDoc tags such as `@param`.

## Releasing

All published packages share one version and are released together, even those that didn't change. Pushing a version tag starts the release workflow, which publishes the packages to npm after a maintainer approves it. [RELEASING.md](../.github/RELEASING.md) has the steps.

### Adding a package

To add a new package:

- **In the repository:** follow an existing package of the same kind, including its README, license, tests and `package.json` fields. Give it the same version as the others, as the release workflow picks up every package in `packages/` except the tests. Add it to the changelog and to the docs that list packages: [plugins.md](plugins.md) and `docs/site/src/navigation.ts` for plugins, [migrating.md](migrating.md) if it replaces a unified plugin, and the [table above](#repository-and-package-layout) if it has a new role.
- **In the playground and shared tests, for a plugin:** search the repository for the name of a similar plugin, and add yours in the same places. In `playground.html`, set `data-since` to the version that will include the plugin, so that the playground disables it for older releases. Do the same for new options. Syntax plugins also need a hostile input in `pathological.test.ts`.
- **On npm, before its first release:** the release workflow can only publish packages that already exist on npm and trust it. Publish a small placeholder version by hand, set up the release workflow as the package's trusted publisher, and require two-factor authentication without bypass tokens. npm drops a trusted publisher that isn't used within two days, so do this right before the release.
- **After its first release:** deprecate the placeholder versions.
