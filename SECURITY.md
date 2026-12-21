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

picomark is designed with linear-time algorithms, non-recursive Markdown traversal, and output/depth/plugin budgets, but we still recommend defense in depth when processing untrusted input. See [docs/security.md](docs/security.md#untrusted-input).

**In scope:**
- Quadratic or worse time on any Markdown or HTML input.
- Unbounded memory or output amplification bypassing picomark's limits.
- Stack overflows on deeply nested Markdown or HTML input.
- `markdownToMarkdown()` / `htmlToMarkdown()` turning plain text into links, images, or raw HTML when picomark or another CommonMark and GFM parser with the same extensions reads the output.
- Security bugs (such as escaping issues, quadratic behavior, or DOM clobbering) in first-party `@picomark/plugin-*` packages.

**Out of scope:**
- Harmful or broken third-party or custom plugins. Plugins are trusted code.
- Output that only goes wrong in parsers that don't follow CommonMark and GFM, or that lack an extension the Markdown uses, such as footnotes.
- XSS from raw HTML or `javascript:` URLs in Markdown input. picomark passes raw HTML through, as the CommonMark spec allows. Always sanitize HTML rendered from untrusted sources, for example with DOMPurify. See [docs/security.md](docs/security.md#sanitizing).
