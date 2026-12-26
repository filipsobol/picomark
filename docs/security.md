# Security and limits

picomark is safe by default: raw HTML in Markdown shows as text, and links with unsafe URLs, such as `javascript:`, are blocked. This page explains [what picomark does for you](#what-picomark-does-for-you), and [what you should do](#what-you-should-do) if you convert Markdown or HTML that you don't trust, such as comments from users.

## What picomark does for you

### Raw HTML and links

This is what `markdownToHtml` and `markdownToHast` do with raw HTML and unsafe URLs by default:

| In the Markdown | In the output |
| --- | --- |
| Raw HTML, such as `<img src=x onerror="alert(1)">` | Text that shows the tags. A block of HTML becomes one paragraph, and Markdown directly inside it isn't parsed. |
| `<br>` without attributes | Stays a line break, as Markdown has no other way to write one in a table cell |
| Comments, such as `<!-- toc -->` | Removed. In a block of HTML, a `<!--` without an end also hides the rest of the block, even inside an attribute. |
| Links and images with `javascript:`, `vbscript:`, `file:` or `data:` URLs, except PNG, JPEG, GIF and WebP images in `data:` URLs | The text of the link, or the description of the image |

So with the default options, you can add the HTML to your page without sanitizing it, even if you don't trust the Markdown. If you use plugins, see [Checking plugins](#checking-plugins) too.

To keep raw HTML and comments, set [`allowDangerousHtml: true`](options.md#allowdangeroushtml). Unsafe URLs in Markdown links and images are still blocked, but raw HTML can then have any URL, such as `<a href="javascript:…">`.

In the other direction, `htmlToMarkdown` removes scripts, styles and attributes such as `onclick`. The only HTML that it writes is `<br>` in table cells and, in rare cases, an empty comment (`<!---->`). `htmlToMarkdown` doesn't check URLs, so links such as `javascript:` stay in the Markdown. `markdownToHtml` blocks them if you convert that Markdown back to HTML.

When picomark writes Markdown, it escapes email addresses and URLs in plain text, so that they don't become links. For example, it writes `a@b.co` as `a\@b.co`. Some other parsers ignore this and link them anyway. If that matters to you, remove such links from the final HTML.

### Hostile input

Even a small input can be written to make a parser run for minutes or use up all memory. picomark is designed to prevent both. To keep conversions fast, the time they take should depend only on how long the input is, not on what's in it. To save memory, picomark limits the size of the output. Normal documents don't come close to these [limits](#limits).

We test this with large amounts of random input, but tests can't find every problem.

## What you should do

If you trust all the Markdown and HTML that you convert, such as your own docs, you can skip this part. Otherwise, start with limiting resources. The other sections depend on what your page shows and how you use picomark.

### Limiting resources

Input that is specially written to be slow can still use far more time and memory than a normal document. In the most extreme cases, converting 1 MB of such Markdown can take about 700 MB of memory and up to a second. To protect your app:

- Limit the size of the input.
- Run the conversion in a separate process or worker, with a time and memory limit.
- Catch errors. picomark throws a `RangeError` when the output would get far too big or HTML is nested too deeply.

### Restricting images, links and IDs

Even without running scripts, attackers can trick or track your readers. For example, they can add a link to a phishing page, or an image that shows them who opened your page. picomark can't tell which websites you trust, so you need to set these limits yourself:

- **Choose which websites images can load from.** A website that hosts an image can see the IP address of everyone who opens the page. To allow only websites that you trust, set `img-src` in your page's Content Security Policy.
- **Choose where links can go.** A link can lead to a phishing page, or open an app on the reader's device, as `vscode:` links do. To allow only some websites, use a [plugin that checks every link](writing-plugins.md#restrict-links).
- **Add a prefix to heading IDs.** If you use [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) or [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#readme), set the `prefix` option, for example to `'h-'`. If you use both, set the same prefix in both. Otherwise, a heading such as `# config` can get the same ID as another element on your page, or create a `window.config` variable.
- **Turn off footnotes if a page shows several documents,** such as comments. Footnotes have the same IDs in every document, so their links can lead to the wrong one. `gfm: false` turns them off, together with the rest of GFM.

### Checking plugins

[First-party plugins](plugins.md#first-party-plugins) are safe to use with documents that you don't trust. You only need to check the functions that you pass to them, such as a highlighter, and set a [prefix for heading IDs](#restricting-images-links-and-ids).

picomark treats the HTML that a plugin adds as trusted, even if the plugin copied it from the document. If you write your own plugin, or use one from someone else, make sure that it escapes or checks what it takes from the document. picomark doesn't check:

- HTML that a plugin inserts as a [`raw` node](plugin-api.md#raw-html).
- Element names and attributes that a plugin sets with `hName`, `hProperties` or [`ctx.setAttribute`](plugin-api.md#ctxsetattribute), including `href` and `src`. This includes what the `html` option of [`@picomark/plugin-directives`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-directives#readme) returns.
- HTML that a highlighter returns.

Everything else is still safe by default. HTML in other nodes shows as text, and the `url` of links and images is checked after the plugins ran.

### Escaping values from the document

Values that you read from a document, such as frontmatter, `ctx.textContent` or the entries of `@picomark/plugin-toc`, are plain text. If you build HTML from them yourself, such as `<title>${title}</title>`, escape them first. Frameworks such as React and Vue do this for you.

### Sanitizing

With the default options, the HTML is already safe, so you don't need a sanitizer. You only need one if HTML or links from a document that you don't trust can get into your page without picomark's checks. This can happen when:

- **You set `allowDangerousHtml: true`.** picomark then keeps all raw HTML, including formulas with [`mathml()`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-math#mathml), which it doesn't check. The `tagFilter` option doesn't make it safe, as it only escapes 9 tags, such as `<script>`, and leaves event handlers and `javascript:` links.
- **Your plugins add HTML or attributes from the document** without checking them.
- **Another tool writes the HTML.** For example, you render the output of `markdownToMdast`, `markdownToMarkdown`, `htmlToMdast` or `htmlToMarkdown` with it, or use picomark's parser in unified through [`/compat`](migrating.md). The tool then gets `javascript:` links, and often raw HTML, from the document.

In these cases, sanitize the finished HTML right before you add it to the page, so that nothing can add unsafe HTML afterwards. In the browser, you can use [DOMPurify](https://github.com/cure53/DOMPurify):

```ts
import { markdownToHtml } from '@picomark/browser';
import DOMPurify from 'dompurify';

const html = markdownToHtml(untrusted, { allowDangerousHtml: true });

element.innerHTML = DOMPurify.sanitize(html);
```

By default, DOMPurify removes HTML that can run scripts, but keeps styles, forms and classes, which can still change how your page looks. Which of them to allow depends on your page. See [DOMPurify's documentation](https://github.com/cure53/DOMPurify#can-i-configure-dompurify) for the options.

Some setups need a different solution:

- **In Node.js,** DOMPurify needs a DOM window. Pass it one from `jsdom` (`DOMPurify(new JSDOM('').window).sanitize(html)`), or use `isomorphic-dompurify`.
- **In unified,** add [`rehype-sanitize`](https://github.com/rehypejs/rehype-sanitize) right before `rehype-stringify` instead.
- **If your page enforces Trusted Types,** DOMPurify has to return a trusted value. See [Trusted Types](trusted-types.md).

## Limits

Every function is designed to run in linear time, and the parser, the tree code and the Markdown writer don't recurse on Markdown nesting, so deep nesting doesn't overflow the stack. The tests and fuzzers look for inputs that break this, but they can't rule them out.

To prevent amplification attacks (where small inputs produce a huge output, similar to how a small ZIP file can unpack to gigabytes), picomark limits its output. The exact limits may change:

- **Trees and parsed HTML elements** (`markdownToMdast`, `markdownToHast`, `htmlToMdast` and `htmlToMarkdown`): at most **1 million + 20 × input length** characters, counting 10 characters per node plus its strings.
- **String outputs** (`markdownToHtml`, `markdownToMarkdown`, `htmlToMarkdown`): at most **1 million + 128 × input length** characters and never more than **500 million**, which is just below the longest string that Node.js and Chrome allow. picomark measures the output while writing it, so it stops early. Content added by plugins allows 8 instead of 128 times its size.
- **Aligned tables** in `markdownToMarkdown` / `htmlToMarkdown`: their own allowance of **1 million + 20 × input length** characters, counting the full width of every column in each row. A table that exceeds it falls back to unaligned output (as with `tablePipeAlign: false`) instead of throwing.
- **HTML nesting depth**: elements nested more than **512 levels deep** (counting `html` and `body`) throw a `RangeError`.
- **HTML attributes** in `@picomark/browser/html`: only the first **1,000** attributes of each element are read, as browsers take longer to read each attribute the more of them an element has. The rest are ignored.
- **Plugin reads and inserts:** plugins that read far more of the document than its size (through `textContent`, `toJSON()`, copied nodes, long `children` or attributes in `data` that changed since the last read, or `ctx.definition` after each of many added or removed definitions) throw a `RangeError`. Plugins that keep inserting nodes pass after pass throw a plain `Error`.

Past the tree or string limit, picomark throws a `RangeError`. Inputs of many megabytes can also hit the JavaScript engine's own limits first, with its own error. The limits don't cover everything a plugin can do: one that inserts a node containing itself, for example, can still run out of memory. Input length is the Markdown or HTML string length plus content added by plugins; for DOM nodes in `@picomark/browser/html`, it is one character per node and attribute plus the text read from them.

> [!NOTE]
> In `@picomark/browser/html`, the browser's `DOMParser` builds the full DOM before picomark can inspect it, so the limits apply during conversion after parsing.

## Reporting a vulnerability

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
