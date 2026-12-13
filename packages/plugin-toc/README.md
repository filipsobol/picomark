# @picomark/plugin-toc

[picomark](https://github.com/filipsobol/picomark) plugin that builds a table of contents: a nested list of links to the document's headings.

```sh
npm install @picomark/plugin-toc
```

## Usage

It works with both `@picomark/node` and `@picomark/browser`.

Add a heading such as `## Contents` or `## Table of contents`, and the plugin puts the list under it:

```ts
import { markdownToMarkdown } from '@picomark/node';
import { toc } from '@picomark/plugin-toc';

markdownToMarkdown('# My project\n\n## Contents\n\n## Install\n\n## Usage\n\n### Options', { plugins: [toc()] });
```

```md
# My project

## Contents

* [Install](#install)
* [Usage](#usage)
  * [Options](#options)

## Install

## Usage

### Options
```

The list replaces everything between that heading and the next heading of the same or higher rank, so running it again updates the list. It links only the headings after it. Without such a heading, the document stays as it is.

Headings get GitHub-style ids, made with `createSlugger()` from [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids), so the links work. When the plugin links anything, every heading without an `id` gets one, not only the linked ones. A heading that already has an `id`, for example from `headingIds()` registered before or after this plugin, keeps it, and the link uses it. With `headingIds({ prefix })`, give this plugin the same `prefix`. `markdownToMarkdown` leaves out ids.

To render the table of contents yourself, for example in a sidebar, pass `onEntries`. It's called after each document with the depth, text and id of each heading the list would link:

```ts
import { markdownToHtml } from '@picomark/node';
import { toc } from '@picomark/plugin-toc';

markdownToHtml('# Install\n\n## Options', { plugins: [toc({ onEntries: (entries) => console.log(entries) })] });
// [{ depth: 1, text: 'Install', id: 'install' }, { depth: 2, text: 'Options', id: 'options' }]
// returns '<h1 id="install">Install</h1>\n<h2 id="options">Options</h2>\n'
```

The `text` of an entry is plain, decoded text, so escape it when you build HTML strings by hand. Frameworks and `textContent` don't need that.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `prefix` | `''` | Added to the start of each generated id, as with `headingIds`. Set it when you render content you don't trust, against DOM clobbering: an id such as `config` makes `window.config` point to the heading. |
| `heading` | `'(table[ -]of[ -])?contents?\|toc'` | Regular expression for the text of the heading to put the list under. It must match the whole text and ignores case. |
| `maxDepth` | `6` | Deepest heading rank to link. |
| `skip` | none | Regular expression for heading texts to leave out, matched the same way as `heading`. |
| `tight` | `true` | Whether the list has no blank lines between items. |
| `ordered` | `false` | Whether the lists are ordered (`1.`). |
| `onEntries` | none | Function called with the entries (`{ depth, text, id }`) of each document. |

## Notable behavior

It links only top-level headings, so not headings in block quotes or lists, and leaves out headings without text. The link text keeps the heading's formatting, such as emphasis and code, but not its links and footnote references. The entry text and the slug are made the same way as by `headingIds`: without inline HTML, image descriptions and footnote references, so `## A <kbd>B</kbd>` links to `#a-b` and `## Notes[^1]` to `#notes`. A heading whose slug would be empty, such as `## 🎉`, links to `#section`. Content hidden from screen readers (`aria-hidden`), such as the links that `headingIds({ autolink: true })` adds, is left out of both the link text and the entry text.
