# Security and limits

To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## Untrusted input

picomark is designed to resist denial-of-service attacks (linear-time parsing, non-recursive Markdown traversal, and output, HTML-depth, and plugin budgets), and is fuzz-tested and mutation-tested. Even so, no parser can guarantee that pathological input will never cause issues. When running picomark on untrusted input, apply defense in depth:

- Limit the size of the input.
- Convert it in a separate process or worker, with a time and memory limit.
- Catch errors. picomark throws a `RangeError` when the output would get far too big or HTML is nested too deeply.
- Sanitize the HTML before you show it.

## Sanitizing

picomark is **not** a sanitizer. Raw HTML in Markdown passes through as CommonMark requires, and `javascript:` or other URLs in links and images pass through as in `remark-rehype` (note that `micromark`'s defaults filter them). The GFM `{ tagFilter: true }` option only escapes GFM's 9 disallowed raw HTML tags (`<script>`, `<style>`, `<iframe>`, etc.) and does **not** protect against XSS on its own (it leaves event handlers and `javascript:` links intact).

Always sanitize HTML before rendering untrusted Markdown, for example with [DOMPurify](https://github.com/cure53/DOMPurify) (which strips dangerous tags, event handlers, and `javascript:` URLs by default):

```ts
import { markdownToHtml } from '@picomark/browser';
import DOMPurify from 'dompurify';

element.innerHTML = DOMPurify.sanitize(markdownToHtml(untrusted));
```

In Node, DOMPurify needs a DOM window: pass a `jsdom` window (`DOMPurify(new JSDOM('').window).sanitize(html)`) or use `isomorphic-dompurify`. If your page enforces Trusted Types, see [Trusted Types](trusted-types.md).

If you generate heading IDs from untrusted Markdown (for example with [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme)), set a `prefix` (such as `'h-'`) to prevent DOM clobbering (e.g., a heading `# config` creating `window.config`) and collisions with picomark's footnote IDs.

## Limits

Every function is designed to run in time linear in its input, and the parser, the tree code and the Markdown writer don't recurse on Markdown nesting, so deep nesting doesn't overflow the stack. The tests and fuzzers look for inputs that break this, but they can't rule them out.

To prevent amplification attacks (such as reference definitions repeating large URLs/titles, short table rows padding empty cells, deep block-quote line prefixes, or unclosed HTML formatting tags reopening across paragraphs), picomark limits its output. The exact limits may change:

- **Trees and parsed HTML elements** (`markdownToMdast`, `markdownToHast`, `htmlToMdast` and `htmlToMarkdown`): at most **1 million + 20 × input length** characters, counting 10 characters per node plus its strings.
- **String outputs** (`markdownToHtml`, `markdownToMarkdown`, `htmlToMarkdown`): at most **1 million + 128 × input length** characters and never more than **500 million**, measured as output is written so amplification stops early. Content added by plugins allows 8 instead of 128 times its size.
- **Table alignment padding** in `markdownToMarkdown` / `htmlToMarkdown`: its own allowance of **1 million + 20 × input length** characters. A table that exceeds it falls back to unaligned output (as with `tablePipeAlign: false`) instead of throwing.
- **HTML nesting depth**: elements nested more than **512 levels deep** (counting `html` and `body`) throw a `RangeError`.
- **Plugin reads and inserts:** plugins that read far more of the document than its size (through `textContent`, `toJSON()`, copied nodes, long `children` or attributes in `data` that changed since the last read, or `ctx.definition` after each of many added or removed definitions), or that keep multiplying nodes pass after pass, throw a `RangeError`.

Past the tree or string limit, picomark throws a `RangeError`. Inputs of many megabytes can also hit the JavaScript engine's own limits first, with its own error. The limits don't cover everything a plugin can do: one that inserts a node containing itself, for example, can still run out of memory. Input length is the Markdown or HTML string length plus content added by plugins; for DOM nodes in `@picomark/browser/html`, it is one character per node and attribute plus the text read from them.

> [!NOTE]
> In `@picomark/browser/html`, the browser's `DOMParser` builds the full DOM before picomark can inspect it, so the limits apply during conversion after parsing.
