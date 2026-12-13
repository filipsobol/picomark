# Changelog

All packages share one version. Changes go under "Unreleased" until the next release, and the release workflow copies each version's section into its GitHub release.

## Unreleased

- **Math:** write formulas as `$x^2$` in text, or as blocks between `$$` lines. Add `@picomark/plugin-math` to turn it on, and KaTeX or MathJax to display the formulas. It replaces `remark-math`.
- **Callouts and other custom blocks:** wrap content in `:::note` and `:::` to make a note, a warning or any other block, and choose the HTML for each. Add `@picomark/plugin-directives` to turn it on. It replaces `remark-directive`.

Both are off by default. Turn them on with the new `syntax` option: `toHtml(markdown, { syntax: [math(), directives()] })`.

## 0.2.0

The first release.

- `@picomark/node` and `@picomark/browser`: Markdown to HTML, mdast and hast, Markdown to Markdown, and HTML to Markdown, with CommonMark 0.31.2 and GFM 0.29.
- Plugins: `@picomark/plugin-alerts`, `@picomark/plugin-breaks`, `@picomark/plugin-external-links`, `@picomark/plugin-heading-ids`, `@picomark/plugin-highlight` and `@picomark/plugin-toc`.
- `@picomark/node/compat`, to use picomark's parser in a unified pipeline while you migrate.
