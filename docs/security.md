# Security and limits

If you convert Markdown or HTML that you don't trust, such as comments from users, do two things:

- **[Sanitize the HTML](#sanitizing)** before you show it. picomark keeps raw HTML and `javascript:` links, so the output can run scripts on your page.
- **[Limit the resources](#untrusted-input)** that a conversion can use. picomark is built to handle hostile input, but no parser can guarantee it.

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

## Untrusted input

Even a small input can be written to make a parser run for minutes or use up all memory. picomark is designed to prevent both. To keep conversions fast, the time they take should depend only on how long the input is, not on what's in it. To save memory, picomark limits the size of the output. Normal documents don't come close to these [limits](#limits).

We test this with large amounts of random input, but tests can't find every problem. So if you don't trust the input, add your own protection too:

- Limit the size of the input. Within picomark's limits, 1 MB of hostile Markdown can still take about 1 GB of memory and a second to convert.
- Run the conversion in a separate process or worker, with a time and memory limit.
- Catch errors. picomark throws a `RangeError` when the output would get far too big or HTML is nested too deeply.

## Limits

Every function is designed to run in linear time, and the parser, the tree code and the Markdown writer don't recurse on Markdown nesting, so deep nesting doesn't overflow the stack. The tests and fuzzers look for inputs that break this, but they can't rule them out.

To prevent amplification attacks (where small inputs produce a huge output, similar to how a small ZIP file can unpack to gigabytes), picomark limits its output. The exact limits may change:

- **Trees and parsed HTML elements** (`markdownToMdast`, `markdownToHast`, `htmlToMdast` and `htmlToMarkdown`): at most **1 million + 20 × input length** characters, counting 10 characters per node plus its strings.
- **String outputs** (`markdownToHtml`, `markdownToMarkdown`, `htmlToMarkdown`): at most **1 million + 128 × input length** characters and never more than **500 million**, which is just below the longest string that Node.js and Chrome allow. picomark measures the output while writing it, so it stops early. Content added by plugins allows 8 instead of 128 times its size.
- **Table alignment padding** in `markdownToMarkdown` / `htmlToMarkdown`: its own allowance of **1 million + 20 × input length** characters. A table that exceeds it falls back to unaligned output (as with `tablePipeAlign: false`) instead of throwing.
- **HTML nesting depth**: elements nested more than **512 levels deep** (counting `html` and `body`) throw a `RangeError`.
- **Plugin reads and inserts:** plugins that read far more of the document than its size (through `textContent`, `toJSON()`, copied nodes, long `children` or attributes in `data` that changed since the last read, or `ctx.definition` after each of many added or removed definitions) throw a `RangeError`. Plugins that keep inserting nodes pass after pass throw a plain `Error`.

Past the tree or string limit, picomark throws a `RangeError`. Inputs of many megabytes can also hit the JavaScript engine's own limits first, with its own error. The limits don't cover everything a plugin can do: one that inserts a node containing itself, for example, can still run out of memory. Input length is the Markdown or HTML string length plus content added by plugins; for DOM nodes in `@picomark/browser/html`, it is one character per node and attribute plus the text read from them.

> [!NOTE]
> In `@picomark/browser/html`, the browser's `DOMParser` builds the full DOM before picomark can inspect it, so the limits apply during conversion after parsing.

## Reporting a vulnerability

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
