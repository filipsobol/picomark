# @picomark/plugin-toc

The `toc` plugin builds a table of contents: a nested list of links to the document's headings.

```sh
npm install @picomark/plugin-toc
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

Add a `<!-- toc -->` comment where you want the table of contents to appear:

**Setup**

```ts
import { markdownToMarkdown } from '@picomark/node';
import { toc } from '@picomark/plugin-toc';

const result = markdownToMarkdown(markdown, {
	plugins: [toc()]
});
```

**Input**

```md
# My project

<!-- toc -->

## Install

## Usage

### Options
```

**Output**

```md
# My project

<!-- toc -->

* [Install](#install)
* [Usage](#usage)
  * [Options](#options)

## Install

## Usage

### Options
```

The list links only the headings that come after it. Without the comment, no list is added.

If there's already a list directly after the comment, the new one replaces it, so you can run the plugin again to update it. Nothing else is removed. If you have a list of your own there, put some text before it.

The comment must be on its own, so it doesn't work inside a paragraph, block quote or list. Spaces and letter case don't matter: `<!--TOC-->` works too.

## Using a heading instead

If your documents have a heading for the table of contents, such as `## Contents`, set the `heading` option to add the list under it:

```ts
toc({ heading: 'contents|table of contents' });
```

This works the same as the comment, except that the list skips the subheadings of that section. If a document has both, the list goes after the comment.

## IDs

The links need IDs to point to, so the plugin gives every heading without an `id` a GitHub-style one, the same as [`@picomark/plugin-heading-ids`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) does. It does this only when it adds a list or passes entries to [`onEntries`](#rendering-it-yourself).

You can use both plugins together. Put `toc()` first, so it doesn't read the links that `autolink` adds as part of the headings. If you set `prefix` in `headingIds()`, set the same one here.

`markdownToMarkdown` leaves out IDs.

## Rendering it yourself

To show the table of contents somewhere else, such as in a sidebar, pass `onEntries`. It's called after each document with the headings that the list links. If there's no place for a list, as in this example, it gets all headings in the document:

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { toc } from '@picomark/plugin-toc';

const html = markdownToHtml(markdown, {
	plugins: [
		toc({
			onEntries: (entries) => console.log(entries)
		})
	]
});
```

**Input**

```md
# Install

## Options
```

**Entries**

```js
[
	{ depth: 1, text: 'Install', id: 'install' },
	{ depth: 2, text: 'Options', id: 'options' }
]
```

The `text` of an entry is plain text, so escape it when you build HTML strings by hand. Frameworks and `textContent` don't need that.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `prefix` | `''` | Added to the start of each generated ID, as with `headingIds`. Set it when you render content you don't trust, as an ID such as `config` makes `window.config` point to the heading (DOM clobbering). |
| `heading` | none | Regular expression for the text of a heading to put the list under if there's no `<!-- toc -->`. It must match the whole text and ignores case. See [Using a heading instead](#using-a-heading-instead). |
| `maxDepth` | `6` | Deepest heading rank to link. |
| `skip` | none | Regular expression for heading texts to leave out, matched the same way as `heading`. |
| `tight` | `true` | Whether the list has no blank lines between items. |
| `ordered` | `false` | Whether the lists are ordered (`1.`). |
| `onEntries` | none | Function called with the entries (`{ depth, text, id }`) of each document. |

## Good to know

- Headings inside other blocks, such as block quotes and lists, are left out. So are headings without text and headings written as HTML (`<h2>`).
- Links keep the formatting of the heading, such as emphasis and code, but not its links and footnote references.
- Content hidden from screen readers (`aria-hidden`) is left out.
- The `<!-- toc -->` comment doesn't work in `htmlToMarkdown`, as it ignores HTML comments. [Use a heading](#using-a-heading-instead) there.
