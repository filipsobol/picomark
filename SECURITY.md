# Security policy

## Supported versions

Security fixes are released for the latest `0.x` version of `@picomark/core`, `@picomark/node`, `@picomark/browser`, `@picomark/vite`, and all first-party `@picomark/plugin-*` packages.

## Reporting a vulnerability

If you discover a security issue (such as a ReDoS, quadratic-time input, stack overflow, a limit bypass, or a Markdown escaping bug), please [report it privately](https://github.com/filipsobol/picomark/security/advisories/new) through GitHub Security Advisories rather than opening a public issue.

Please include:
- The package name, entry point, and version (e.g., `@picomark/node/html`).
- Your runtime (Node.js or browser version).
- A minimal input and snippet that reproduces the issue.

This is a maintainer-run open-source project; reports are triaged on a best-effort basis.

## Scope

picomark is designed with linear-time algorithms, non-recursive Markdown traversal, and output/depth/plugin budgets, but we still recommend defense in depth when processing untrusted input. See [docs/security.md](docs/security.md#limiting-resources).

**In scope:**
- Quadratic or worse time on any Markdown or HTML input.
- Unbounded memory or output amplification bypassing picomark's limits.
- Stack overflows on deeply nested Markdown or HTML input.
- `markdownToMarkdown()` / `htmlToMarkdown()` turning plain text into links, images, or raw HTML when picomark, GitHub, remark or another parser that follows the CommonMark and GFM specs reads the output.
- XSS from Markdown input with the default options.
- Security bugs (such as escaping issues, quadratic behavior, or DOM clobbering) in first-party `@picomark/plugin-*` packages.

**Out of scope:**
- Harmful or broken third-party or custom plugins. picomark doesn't check the HTML and attributes that plugins add.
- Correct Markdown that another parser reads wrong, because it has a bug or doesn't support an extension that the Markdown uses, such as footnotes.
- Email addresses, `http://`, `https://` and `www.` URLs in plain text that another parser links even though picomark escaped them. The link only goes to the address that the text shows.
- XSS from raw HTML in Markdown input with `allowDangerousHtml: true`, or from `raw` nodes that a custom plugin inserts. Sanitize that HTML, for example with DOMPurify. See [docs/security.md](docs/security.md#sanitizing).
