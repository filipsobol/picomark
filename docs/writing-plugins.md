# Plugins and syntax trees

picomark uses unified's mdast data model. Plugins visit the nodes of the parsed document and change them through `ctx`. Without plugins, `markdownToHtml()` builds no tree at all.

For ready-made plugins, see [plugins](plugins.md).

Plugins work on the parsed document, so they can't add new syntax to the parser. For simple cases, such as `:smile:` or `@mentions`, a plugin can find the pattern in `text` nodes and replace it.

## Writing a plugin

A plugin is a plain object with a `name`, optional `before` / `after` lifecycle hooks, and visitor methods named after mdast node types (`heading`, `link`, `code`, `text`, `yaml`, `toml`, etc.):

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

const headingIds: Plugin = {
	name: 'heading-ids',
	heading(node, ctx) {
		const slug = ctx
			.textContent(node)
			.toLowerCase()
			.trim()
			.replace(/[^\w\s-]/g, '')
			.replace(/\s+/g, '-');

		ctx.setAttribute(node, 'id', slug);
	},
};

markdownToHtml('# Hello world', { plugins: [headingIds] });
// '<h1 id="hello-world">Hello world</h1>\n'
```

### Execution order

- `before(root, ctx)` hooks run in plugin order before the walk starts.
- During the walk, **all plugins' visitors for a given node run in plugin order before moving to the next node** (they interleave per node rather than running one plugin over the entire tree at a time).
- Edits apply immediately. Nodes inserted during a walk are visited on the next pass, up to 100 passes.
- `after(root, ctx)` hooks run in plugin order after the walk finishes.
- The walk is non-recursive, so deeply nested documents don't overflow the stack. Plugin reads and inserts are bounded by [picomark's limits](security.md#limits).

## Context API

Nodes passed to visitors are read-only `NodeView` objects with standard mdast fields (`type`, `depth`, `url`, `value`, `position`, etc.; `children`, `align` and `data` are frozen). TypeScript knows the fields in a visitor, in a `NodeView<'heading'>`, or after you check `node.type` (not `'url' in node`, which is always true). `node.position` is `undefined` in `@picomark/browser/html` and when `position: false` is passed. All mutations go through `ctx`:

| Method / Property | Description |
| --- | --- |
| `ctx.source` | The text that `position` offsets point into: the Markdown without a byte order mark, or the HTML for `htmlToMarkdown`. It's empty in `@picomark/browser/html`. |
| `ctx.parent(node)` | Returns the parent `NodeView`, or `null` for `root`. |
| `ctx.textContent(node)` | Plain text content of `node` and its descendants. |
| `ctx.definition(reference)` | The `definition` that a `linkReference` or `imageReference` refers to, or `null`. |
| `ctx.descendants(node, type?)` | Iterates over the descendants of `node` in document order, or only those of `type`, such as `'heading'`. |
| `ctx.set(node, field, value)` | Updates a field: `value`, `url`, `title`, `alt`, `lang`, `meta`, `depth`, `checked`, or `start`, and `name` or `attributes` of a directive. `hName` sets the HTML element that the node renders as. |
| `ctx.setAttribute(node, name, value)` | Sets an HTML attribute on the rendered element (equivalent to `data.hProperties[name] = value`). Affects `markdownToHtml` and `markdownToHast`; ignored by `markdownToMarkdown`. |
| `ctx.getAttribute(node, name)` | An attribute that a plugin set, `false` if one removed it, or `undefined`. Leaves out those picomark renders itself, such as `href`. |
| `ctx.replace(node, content)` | Replaces `node` with new content. |
| `ctx.remove(node)` | Removes `node` from the tree. |
| `ctx.insertBefore(node, content)` | Inserts content immediately before `node`. |
| `ctx.insertAfter(node, content)` | Inserts content immediately after `node`. |
| `ctx.prepend(node, content)` | Inserts content before the children of `node`, even if it has none. |
| `ctx.append(node, content)` | Inserts content after the children of `node`, even if it has none. |

`content` passed to `replace`, `insertBefore`, `insertAfter`, `prepend` or `append` can be:
- a plain mdast node (or array of nodes),
- an existing `NodeView` (copied, preserving its positions), or
- a string (inserted as a `text` node).

`ctx.descendants` collects the nodes when you call it, so you can edit the tree inside the loop: nodes inserted while iterating aren't yielded, and nodes removed before their turn are skipped. Like `children`, it leaves out what's inside image descriptions. Like the walk, it's safe on deeply nested documents.

On inserted mdast nodes, `data.hName` and `data.hProperties` render just as in `remark-rehype`. `data.hChildren` is not supported, and other `data` fields are dropped, except `directiveLabel`.

The `value` of an `html` node is written as given, so it must be complete HTML, not half a tag or comment. `markdownToMarkdown` leaves out an unclosed block such as `<!--` or `<pre>` with content after it.

With [syntax plugins](plugins.md#syntax-plugins) turned on, your plugins can also visit, change and insert the nodes they add: `inlineMath` and `math` (with a `value`), and `containerDirective` (with a `name` and `attributes`). The label of a directive is its first paragraph, with `data.directiveLabel` set to `true`.

## Recipes

### External links (`target="_blank"`)

[`@picomark/plugin-external-links`](plugins.md) does this with more options. As a recipe:

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

const externalLinks: Plugin = {
	name: 'external-links',
	link(node, ctx) {
		if (/^https?:\/\//.test(node.url)) {
			ctx.setAttribute(node, 'target', '_blank');
			ctx.setAttribute(node, 'rel', 'noopener noreferrer');
		}
	},
};

markdownToHtml('[Example](https://example.com)', { plugins: [externalLinks] });
// '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">Example</a></p>\n'
```

### Extract a table of contents

[`@picomark/plugin-toc`](plugins.md) does this with GitHub-style slugs and can also insert the list into the document. As a recipe:

```ts
import { type Plugin, markdownToHtml } from '@picomark/node';

interface TocEntry {
	depth: number;
	text: string;
	id: string;
}

function createToc(entries: TocEntry[]): Plugin {
	return {
		name: 'toc',
		// After the walk, so headings that other plugins inserted are listed in document order too.
		after(root, ctx) {
			for (const heading of ctx.descendants(root, 'heading')) {
				const text = ctx.textContent(heading);
				const id = text.toLowerCase().replace(/\s+/g, '-');

				ctx.setAttribute(heading, 'id', id);
				entries.push({ depth: heading.depth, text, id });
			}
		},
	};
}

const toc: TocEntry[] = [];
const html = markdownToHtml('# Intro\n\n## Usage', { plugins: [createToc(toc)] });
```

### Rewrite links during HTML → Markdown

```ts
import type { Plugin } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';

const upgradeHttps: Plugin = {
	name: 'upgrade-https',
	link(node, ctx) {
		ctx.set(node, 'url', node.url.replace(/^http:/, 'https:'));
	},
};

htmlToMarkdown('<p><a href="http://example.com">Docs</a></p>', {
	plugins: [upgradeHttps],
	position: false, // skip position tracking when unused (faster)
});
// '[Docs](https://example.com)\n'
```

### Edit frontmatter

In trees, frontmatter is a `yaml` or `toml` node with a raw `value` string:

```ts
import { type Plugin, markdownToMarkdown } from '@picomark/node';

const stampFrontmatter: Plugin = {
	name: 'stamp-frontmatter',
	yaml(node, ctx) {
		ctx.set(node, 'value', `${node.value}\nupdated: 2026-12-07`);
	},
};

markdownToMarkdown('---\ntitle: Hello\n---\n\nBody', { plugins: [stampFrontmatter] });
```

## Plain trees (`markdownToMdast` and `markdownToHast`)

Use `markdownToMdast()` or `markdownToHast()` when you need plain mdast or hast objects, for example to inspect them, render them yourself or pass them to remark and rehype utilities:

```ts
import { markdownToHast, markdownToMdast } from '@picomark/node';

const mdast = markdownToMdast('# Hello', { position: false });
const hast = markdownToHast('# Hello');
```

- `markdownToMdast(markdown, { gfm, frontmatter, breaks, syntax, plugins, position })` returns the mdast tree that `remark-parse` + `remark-gfm` + `remark-frontmatter` (`['yaml', 'toml']`) produces, apart from a few [differences](compatibility.md#api). Pass `position: false` to omit `position` objects (both in the returned tree and in plugin views) for faster parsing.
- `markdownToHast(markdown, options)` returns the hast tree that `remark-rehype` builds with `allowDangerousHtml: true`.

## Existing remark and rehype plugins

The `plugins` option takes only picomark plugins. While you migrate, you can keep your remark and rehype plugins in a unified pipeline that uses picomark's parser. See the [migration guide](migrating.md).
