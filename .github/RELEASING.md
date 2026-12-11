# Releasing

All published packages share one version, and `CHANGELOG.md` is written by hand.

1. Set the new version in every published `package.json`. In `CHANGELOG.md`, rename `## Unreleased` to `## <version>`, and add an empty `## Unreleased` above it. A prerelease such as `0.2.0-beta.0` needs that exact version in both, and publishes to the `beta` dist-tag.
2. Commit and push `main`, and wait for CI to pass.
3. Tag and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.
4. The `Release` workflow (`.github/workflows/release.yml`) checks that every package has the tag's version, runs all checks and packs the packages. After you approve it in the `release` environment, it publishes them to npm, dependencies first, and creates the GitHub release from the changelog section. If publishing fails partway, re-run the workflow: it skips packages already published.

pnpm packs the packages, as it replaces `workspace:` versions. npm publishes them, as it supports trusted publishing: npm trusts this workflow through a short-lived GitHub token, so no npm token is stored anywhere, and each version gets provenance that links it to the commit it was built from. Publishing runs in a separate job without a checkout or install, so no dev dependency runs while that token is available.

One-time setup: a `release` environment in the GitHub repository, with you as required reviewer and limited to `v*` tags; a public repository, for provenance; and on npmjs.com, a trusted publisher for each package with repository `filipsobol/picomark`, workflow `release.yml`, environment `release` and "Allow npm publish" ticked.
