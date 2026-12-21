# @picomark/plugin-heading-ids

The `headingIds` plugin gives headings GitHub-style IDs, so links such as `#hello-world` work. It can also add a link to each heading.

```sh
npm install @picomark/plugin-heading-ids
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { headingIds } from '@picomark/plugin-heading-ids';

const html = markdownToHtml(markdown, {
	plugins: [headingIds()]
});
```

**Input**

```md
# Hello world

## Usage

## Usage
```

**Output**

```html
<h1 id="hello-world">Hello world</h1>
<h2 id="usage">Usage</h2>
<h2 id="usage-1">Usage</h2>
```

## How IDs are made

IDs look like the ones on GitHub:

- The heading's text is lowercased, spaces become `-`, and only letters (in any script), digits, `_` and `-` are kept. So `C++ & C#` gets `c--c`.
- If headings in the same document have the same text, the later ones get a number: `usage`, `usage-1`, `usage-2`.
- HTML tags (but not the text between them), image descriptions and footnote references are left out, so `## Notes[^1]` gets `notes`.
- A heading with no text left for an ID, such as `## 🎉`, gets `section`.
- A heading that already has an `id`, for example from another plugin, keeps it.

The plugin runs after the visitors of other plugins, so headings that they add get IDs too.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `prefix` | `''` | Added to the start of each generated ID and its link, such as `'h-'`. |
| `autolink` | `false` | Adds a link to each heading. See [Links](#links). |

Set `prefix` when you render content you don't trust. Without it, a heading can get an ID that your page already uses: `# Config` makes `window.config` point to the heading (DOM clobbering), and `# Footnote label` gets the same ID as picomark's footnotes section.

## Links

Set `autolink` to add a link to the heading's ID inside each heading:

```ts
markdownToHtml('## Usage', {
	plugins: [
		headingIds({ autolink: true })
	]
});
// '<h2 id="usage"><a href="#usage" aria-hidden="true" tabindex="-1">' +
// '<span class="icon icon-link"></span></a>Usage</h2>\n'

markdownToHtml('## Usage', {
	plugins: [
		headingIds({
			autolink: {
				behavior: 'append',
				content: '#',
				properties: { className: ['anchor'] }
			}
		})
	]
});
// '<h2 id="usage">Usage<a href="#usage" class="anchor">#</a></h2>\n'
```

`autolink` takes `true` for the defaults, or these options:

| Option | Default | Description |
| --- | --- | --- |
| `behavior` | `'prepend'` | Where the link goes: first in the heading (`'prepend'`), last (`'append'`) or around its content (`'wrap'`). |
| `content` | an empty `<span class="icon icon-link">` | Content of a prepended or appended link: a string, or mdast nodes such as `{ type: 'raw', value: '<svg>…</svg>' }`. HTML in an `html` node [shows as text](https://github.com/filipsobol/picomark/blob/main/docs/plugin-api.md#raw-html). |
| `properties` | `{ ariaHidden: 'true', tabIndex: -1 }` for `'prepend'` and `'append'`, none for `'wrap'` | HTML attributes of the link. Both HTML names (`aria-hidden`) and hast names (`ariaHidden`) work. |

Use `autolink` only when you output HTML. `markdownToMarkdown` leaves out IDs but writes the links, so with `behavior: 'wrap'`, `# Usage` becomes `# [Usage](#usage)`.

Non-ASCII characters in link URLs are percent-encoded, as in all links: `href="#h%C3%A9llo"` for `id="héllo"`. Browsers treat both the same.

## Making the same IDs yourself

To make the same IDs as the plugin in your own code, for example for a table of contents, use `createSlugger()`. It returns a function that numbers repeats:

```ts
import { createSlugger } from '@picomark/plugin-heading-ids';

const slug = createSlugger();

slug('Usage'); // 'usage'
slug('Usage'); // 'usage-1'
```

If you're writing a plugin, `headingText(node)` returns the text that the ID is made from. It's plain text, so escape it when you build HTML strings by hand. Frameworks and `textContent` don't need that.
