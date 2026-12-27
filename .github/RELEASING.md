# Releasing

All published packages share one version, and `docs/changelog.md` is written by hand. Releases are made from the `release` branch, which also deploys [picomark.dev](https://picomark.dev). After each push to it, the `Sync` workflow (`.github/workflows/sync.yml`) merges it back into `main`, or opens a pull request if it can't. Don't resolve its conflicts in GitHub's editor, as that merges `main` into `release` and deploys it. Merge `release` into `main` locally instead, and push `main`.

1. Merge `main` into `release`.
2. Set the new version in every published `package.json` with `pnpm --filter './packages/*' --filter '!@picomark/tests' exec npm pkg set version=<version>`. In `docs/changelog.md`, rename `## Unreleased` to `## <version>`. Don't add a new, empty `## Unreleased`, as the website would show it at the top of the changelog. The first change after the release adds it on `main`. A prerelease such as `0.2.0-beta.0` needs that exact version in both, and publishes to the `beta` dist-tag.
3. Run `pnpm --filter picomark-docs add-release`, which adds the version to the playground as `docs/public/releases/<version>.js`.
4. Commit and push `release`, and wait for CI to pass.
5. Tag and push the tag: `git tag -m v0.2.0 v0.2.0 && git push origin v0.2.0`.
6. The `Release` workflow (`.github/workflows/release.yml`) checks that every package has the tag's version, runs all checks and packs the packages. After you approve it in the `release` environment, it publishes them to npm, dependencies first, and creates the GitHub release from the changelog section. If publishing fails partway, re-run the workflow: it skips packages already published.

pnpm packs the packages, as it replaces `workspace:` versions. npm publishes them, as it supports trusted publishing: npm trusts this workflow through a short-lived GitHub token, so no npm token is stored anywhere, and each version gets provenance that links it to the commit it was built from. Publishing runs in a separate job without a checkout or install, so no dev dependency runs while that token is available.

One-time setup: a `release` environment in the GitHub repository, with a maintainer as required reviewer and limited to `v*` tags; a public repository, for provenance; and on npmjs.com, a trusted publisher for each package with repository `filipsobol/picomark`, workflow `release.yml`, environment `release` and "Allow npm publish" ticked. A new package also needs a first version published by hand, see [Adding a package](../docs/development.md#adding-a-package).

The `Sync` workflow also needs "Allow GitHub Actions to create and approve pull requests" in the repository's Actions settings.

The website is a Cloudflare Worker that only serves files, set up in `wrangler.jsonc` and connected to this repository. Its production branch is `release`, the build command is `pnpm --filter picomark-docs build`, and the deploy and preview commands are Cloudflare's defaults. Node.js comes from `.node-version`, and pnpm from `packageManager` in `package.json`.
