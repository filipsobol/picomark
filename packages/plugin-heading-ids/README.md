# @picomark/plugin-heading-ids

[picomark](https://github.com/filipsobol/picomark) plugin that gives headings GitHub-style ids, so links such as `#hello-world` work, and can add a link to each heading.

```sh
npm install @picomark/plugin-heading-ids
```

## Usage

It works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';

markdownToHtml('# Hello world\n\n## Usage\n\n## Usage', { plugins: [headingIds()] });
// '<h1 id="hello-world">Hello world</h1>\n<h2 id="usage">Usage</h2>\n<h2 id="usage-1">Usage</h2>\n'
```

Slugs are made the way GitHub makes them: the heading's text in lowercase, with only letters (in any script), digits, `_`, `-` and spaces kept, and each space turned into `-`. So `C++ & C#` gets `c--c`. Repeats are numbered (`usage`, `usage-1`), and numbering starts again for each document. The text leaves out inline HTML, image descriptions and footnote references: `## Notes[^1]` gets `notes`. Ids and links are added at the end, after other plugins' visitors, with ids numbered in document order. A heading that already has an `id`, for example from another plugin, keeps it. A heading whose slug would be empty, such as `## 🎉` or `##`, gets `section`. It's numbered together with headings titled "Section".

To make your own slugs the same way, for example for a table of contents, use `createSlugger()`. It returns a function that numbers repeats:

```ts
import { createSlugger } from '@picomark/plugin-heading-ids';

const slug = createSlugger();

slug('Usage'); // 'usage'
slug('Usage'); // 'usage-1'
```

In a plugin, `headingText(node)` returns the text that the slug is made from: like `ctx.textContent(node)`, but without inline HTML and image descriptions. It's plain, decoded text, so escape it when you build HTML strings by hand. Frameworks and `textContent` don't need that.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `prefix` | `''` | Added to the start of each generated id and its link, such as `'h-'`. |
| `autolink` | `false` | Adds a link to each heading. See [Links](#links). |

Set `prefix` when you render content you don't trust: an id such as `config` makes `window.config` point to the heading (DOM clobbering), and `# Footnote label` would get the same id as picomark's footnotes section.

## Links

Set `autolink` to add a link to the heading's id inside each heading:

```ts
markdownToHtml('## Usage', { plugins: [headingIds({ autolink: true })] });
// '<h2 id="usage"><a href="#usage" aria-hidden="true" tabindex="-1"><span class="icon icon-link"></span></a>Usage</h2>\n'

markdownToHtml('## Usage', {
	plugins: [headingIds({ autolink: { behavior: 'append', content: '#', properties: { className: ['anchor'] } } })],
});
// '<h2 id="usage">Usage<a href="#usage" class="anchor">#</a></h2>\n'
```

`autolink` takes `true` for the defaults, or these options:

| Option | Default | Description |
| --- | --- | --- |
| `behavior` | `'prepend'` | Where the link goes: first in the heading (`'prepend'`), last (`'append'`) or around its content (`'wrap'`). |
| `content` | an empty `<span class="icon icon-link">` | Content of a prepended or appended link: a string, or mdast nodes such as `{ type: 'html', value: '<svg>…</svg>' }`. |
| `properties` | `{ ariaHidden: 'true', tabIndex: -1 }` for `'prepend'` and `'append'`, none for `'wrap'` | HTML attributes of the link. Both HTML names (`aria-hidden`) and hast names (`ariaHidden`) work. |

Links are added to the document, so `markdownToMarkdown` writes them too: `# Usage` becomes `# [<span class="icon icon-link"></span>](#usage)Usage` with the defaults, or `# [Usage](#usage)` with `behavior: 'wrap'`. Use `autolink` only for HTML. `markdownToMarkdown` leaves out ids.

Non-ASCII characters in link URLs are percent-encoded, as in all links: `href="#h%C3%A9llo"` for `id="héllo"`. Browsers treat both the same.
