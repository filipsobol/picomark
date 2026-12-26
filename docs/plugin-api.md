# Plugin API

This page lists everything a [document plugin](plugins.md#document-plugins) can do. For a first plugin and recipes, see [writing plugins](writing-plugins.md).

Examples without an import run inside a hook or visitor. There, `root`, `heading`, `link` and so on are nodes of that type, and `ctx` is the context.

## Plugin

A plugin is an object with a name, hooks and visitors:

```ts
import { markdownToHtml, type Plugin } from '@picomark/node';

const plugin: Plugin = {
	name: 'my-plugin',
	before(root, ctx) {},
	heading(node, ctx) {},
	link(node, ctx) {},
	after(root, ctx) {}
};

markdownToHtml('# Hello', {
	plugins: [plugin]
});
```

| Key | What it is |
| --- | --- |
| `name` | Required. Shown in error messages. |
| `before` | Hook that runs once, before any visitor. Gets the root. |
| [A node type](#node-types), such as `heading` | Visitor that runs for each node of that type |
| `after` | Hook that runs once, after all visitors. Gets the root. |

- Any other key throws, so a typo such as `headings` doesn't go unnoticed. Keep state in a closure rather than in the plugin object.
- Hooks and visitors must be synchronous. Returning a promise throws. Other return values are ignored.
- Errors that you throw in a plugin reach the code that called picomark.

## Order

picomark runs plugins in this order:

1. All `before` hooks run, in the order of the `plugins` option.
2. picomark walks the document from top to bottom, parents before children. For each node, it calls the visitors of all plugins, in order, and then goes on to the next node.
3. If plugins inserted nodes in `before` or in a visitor, another pass visits only those nodes. This repeats until a pass inserts nothing.
4. All `after` hooks run, in order. Nodes that they insert aren't visited.

![Two plugins, a and b, on a heading and a paragraph. Both `before` hooks run first. In pass 1, the visitors of a and b run for the heading, and then for the paragraph. Plugin a inserts a paragraph after the heading, which pass 2 visits. Both `after` hooks run last.](public/architecture/order.svg)

Edits apply immediately, so the next plugin sees them. After a visitor removes or replaces a node, no other visitor runs for it or its children.

If plugins still insert nodes after 100 passes, or earlier if the document keeps growing, picomark throws an error that names the plugin. Plugins that read far more text than the document has also get an error. See [limits](security.md#limits).

## Nodes

Plugins get a `NodeView`: a read-only view of an [mdast](https://github.com/syntax-tree/mdast) node. Change it through `ctx`. Assigning to it throws.

| Field | What it is |
| --- | --- |
| `type` | [Node type](#node-types) |
| `children` | Views of the child nodes. Empty for nodes that can't have any. |
| `position` | [Where the node is in the source](#position), or `undefined` |
| `data` | What plugins set: `hName` (HTML element) and `hProperties` (HTML attributes), or `undefined` if they set nothing |

The other fields depend on the type. `children`, `data`, and array and object fields are frozen.

A view works only while plugins run. Using it after the conversion returned, or after its node was removed or replaced, throws. To keep something for later, copy the fields you need. For debugging, `JSON.stringify(node)` prints a node as plain mdast, with `raw` nodes.

### Node types

The table below lists the node types and their fields. [`ctx.set`](#ctxset) can change every field except `ordered`, `spread`, `align`, `identifier`, `label` and `referenceType`. It can't change `raw` nodes.

"Element" tells whether the node renders as an HTML element, so that `hName` and [`ctx.setAttribute`](#ctxsetattribute) work.

| Type | Fields | Can have children | Element |
| --- | --- | :---: | :---: |
| `root` | | ✅ | ❌ |
| `paragraph` | | ✅ | ✅ |
| `heading` | `depth` | ✅ | ✅ |
| `blockquote` | | ✅ | ✅ |
| `list` | `ordered`, `start`, `spread` | ✅ | ✅ |
| `listItem` | `checked`, `spread` | ✅ | ✅ |
| `code` | `value`, `lang`, `meta` | ❌ | ✅ |
| `html` | `value` | ❌ | ❌ |
| `raw` | `value` | ❌ | ❌ |
| `thematicBreak` | | ❌ | ✅ |
| `table` | `align` | ✅ | ✅ |
| `tableRow`, `tableCell` | | ✅ | ✅ |
| `definition` | `url`, `title`, `identifier`, `label` | ❌ | ❌ |
| `footnoteDefinition` | `identifier`, `label` | ✅ | ❌ |
| `yaml`, `toml` | `value` | ❌ | ❌ |
| `text` | `value` | ❌ | ❌ |
| `emphasis`, `strong`, `delete` | | ✅ | ✅ |
| `inlineCode` | `value` | ❌ | ✅ |
| `break` | | ❌ | ✅ |
| `link` | `url`, `title` | ✅ | ✅ |
| `image` | `url`, `title`, `alt` | ❌ | ✅ |
| `linkReference` | `identifier`, `label`, `referenceType` | ✅ | ✅ |
| `imageReference` | `identifier`, `label`, `referenceType`, `alt` | ❌ | ✅ |
| `footnoteReference` | `identifier`, `label` | ❌ | ✅ |

- `html` is both a block of HTML and a single tag in text. `a <b>c</b>` has two `html` nodes, with a `text` node between them.
- `raw` is HTML that a plugin inserted. mdast has no such type. See [raw HTML](#raw-html).
- `checked` is `null` for items that aren't tasks. `spread` tells whether there are blank lines between the items of a list, or in an item.
- `[text](url)` is a `link`, but `[text][label]` is a `linkReference`, whose URL is in a `definition`. Images work the same way.

[Syntax plugins](plugins.md#syntax-plugins) add more types. Your plugin can use them when the `syntax` option turns them on:

| Type | Fields | Can have children | Element |
| --- | --- | :---: | :---: |
| `inlineMath` | `value` | ❌ | ✅ |
| `math` | `value`, `meta` | ❌ | ✅ |
| `containerDirective` | `name`, `attributes` | ✅ | ✅ |

If a directive has a label, it's the first child: a paragraph with `data.directiveLabel` set to `true`.

### Position

`position` holds the `start` and `end` of a node in the source, each with a `line` and `column` that count from 1, and an `offset` that counts from 0.

`position` is `undefined` for nodes that plugins inserted (copies of a view keep theirs), with the option `position: false`, and in `@picomark/browser/html`.

## Reading the tree

### `ctx.source`

```ts
readonly source: string
```

The text that positions point into: the Markdown without a byte order mark (BOM) and with U+FFFD instead of NUL, or the HTML for `htmlToMarkdown` and `htmlToMdast`. It's empty in `@picomark/browser/html`.

```ts
const { start, end } = link.position!;

ctx.source.slice(start.offset, end.offset); // '[Docs](/docs)'
```

### `ctx.parent`

```ts
parent(node: NodeView): NodeView | null
```

The parent of a node, or `null` for the root.

```ts
if (ctx.parent(heading)?.type === 'root') {
	// Not in a list or blockquote.
}
```

### `ctx.descendants`

```ts
descendants<T extends NodeType = NodeType>(
	node: NodeView,
	type?: T,
): IterableIterator<NodeView<T>>
```

All nodes inside `node`, in document order, or only those of one type. Throws if the type doesn't exist.

The nodes are collected when you call it, so you can edit the tree in the loop. It leaves out nodes that you insert in the loop, and those you remove before their turn.

```ts
for (const image of ctx.descendants(root, 'image')) {
	ctx.setAttribute(image, 'loading', 'lazy');
}
```

### `ctx.textContent`

```ts
textContent(node: NodeView): string
```

The text of a node and everything in it, without Markdown syntax. It includes raw HTML tags, the `alt` text of images, and frontmatter. Line breaks from `break` nodes are left out.

```ts
// ## Hello *world*
ctx.textContent(heading); // 'Hello world'
```

To make the same IDs as `@picomark/plugin-heading-ids`, use its [`headingText` and `createSlugger`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-heading-ids#readme) instead.

### `ctx.definition`

<span class="since">Introduced in 0.3.0</span>

```ts
definition(
	reference: NodeView<'linkReference' | 'imageReference'>,
): NodeView<'definition'> | null
```

The definition that a reference points to, or `null` if there's none. Throws for other nodes.

```ts
// [Docs][1]
//
// [1]: /docs
ctx.definition(linkReference)?.url; // '/docs'
```

### `ctx.getAttribute`

<span class="since">Introduced in 0.3.0</span>

```ts
getAttribute(
	node: NodeView,
	name: string,
): string | number | boolean | readonly (string | number)[] | undefined
```

An HTML attribute that a plugin set, `false` if a plugin removed it, or `undefined`. Attributes that picomark writes itself, such as `href`, aren't included: read `link.url` instead. Throws if the name isn't valid.

```ts
if (ctx.getAttribute(heading, 'id') === undefined) {
	ctx.setAttribute(heading, 'id', 'intro');
}
```

## Changing the tree

### `ctx.set`

```ts
set(
	node: NodeView,
	field: string,
	value: string | number | boolean | object | null,
): void
```

Changes a field of a node. TypeScript knows which value each field takes. Throws if the [node type](#node-types) doesn't have the field, if the value doesn't fit, or if the node is a [`raw` node](#raw-html).

| Field | Value |
| --- | --- |
| `value`, `url`, `alt` | A string |
| `title`, `lang`, `meta` | A string, or `null` for none |
| `depth` | An integer from 1 to 6 |
| `checked` | `true`, `false`, or `null` for an item that isn't a task |
| `start` | An integer, or `null` for the default. Throws for bullet lists. |
| `name`, `attributes` | The name of a directive, and an object with its attributes. Since 0.3.0. |
| `hName` | Name of the HTML element to render the node as. Since 0.3.0. |

```ts
ctx.set(heading, 'depth', 2);

ctx.set(paragraph, 'hName', 'div'); // <div>…</div> instead of <p>…</p>
```

For other changes, such as a different type, [replace](#ctxreplace) the node.

### `ctx.setAttribute`

```ts
setAttribute(
	node: NodeView,
	name: string,
	value: string | number | boolean | readonly (string | number)[] | null,
): void
```

Sets an HTML attribute. Throws if the node [doesn't render as an element](#node-types), if the name can't be an HTML attribute, or if the value has another type.

```ts
ctx.setAttribute(link, 'target', '_blank'); // target="_blank"

ctx.setAttribute(link, 'class', ['button', 'large']); // class="button large"

ctx.setAttribute(link, 'download', true); // download

ctx.setAttribute(link, 'href', null); // Removes it
```

- `null` and `false` remove an attribute, even one that picomark writes itself, such as `href`.
- For ARIA attributes, pass `'true'` as a string. The boolean `true` writes a name without a value.
- The names used in hast work too: `className` sets `class`, and `ariaHidden` sets `aria-hidden`.
- Values are escaped, but not checked. Don't pass on an `onclick`, a `style` or a URL from a document you don't trust.
- `href` and `src` don't bring back a [blocked link or image](security.md#raw-html-and-links), which has no element. To change its URL, use `ctx.set(link, 'url', …)`. The new URL is checked too.

`markdownToHtml` and `markdownToHast` render attributes and `hName`. `markdownToMdast` returns them in `data`. `markdownToMarkdown` and `htmlToMarkdown` ignore them.

### `ctx.replace`

```ts
replace(node: NodeView, content: Content | readonly Content[]): void
```

Replaces a node and everything in it with other [content](#content). Throws for the root.

```ts
// Removes the link, but keeps its text.
ctx.replace(link, link.children);
```

### `ctx.remove`

```ts
remove(node: NodeView): void
```

Removes a node and everything in it. Throws for the root.

```ts
ctx.remove(image);
```

### `ctx.insertBefore` and `ctx.insertAfter`

```ts
insertBefore(node: NodeView, content: Content | readonly Content[]): void
insertAfter(node: NodeView, content: Content | readonly Content[]): void
```

Insert [content](#content) next to a node. Throw for the root.

```ts
ctx.insertAfter(heading, {
	type: 'paragraph',
	children: ['Updated today.']
});
```

### `ctx.prepend` and `ctx.append`

<span class="since">Introduced in 0.3.0</span>

```ts
prepend(node: NodeView, content: Content | readonly Content[]): void
append(node: NodeView, content: Content | readonly Content[]): void
```

Insert [content](#content) as the first or last children of a node. Throw for nodes that [can't have children](#node-types).

```ts
ctx.append(heading, [
	' ',
	{ type: 'link', url: '#intro', children: ['#'] }
]);
```

## Content

You can insert these kinds of content into the tree:

- **A string,** which becomes a `text` node. It isn't parsed as Markdown, and HTML in it is escaped.
- **A plain mdast node.** Its `children` can be strings, views and other plain nodes.
- **A view,** which is copied with everything in it. Pass the view itself, as a spread one (`{ ...node }`) throws.
- **An array** of these.

Fields that a node can't do without must be there, or it throws: `value`, `url`, `depth` of a heading, the `identifier` or `label` of references and definitions, and `name` of a directive. Inserting a `root`, an unknown type, or the node of a syntax plugin that isn't turned on throws too.

picomark doesn't check that a node fits where you put it. A `paragraph` inside a `heading` gives you a `<p>` in an `<h1>`.

To set the element and attributes of a new node, use `data`:

```ts
ctx.insertAfter(heading, {
	type: 'paragraph',
	children: ['Updated today.'],
	data: {
		hName: 'aside',
		hProperties: { className: ['note'] }
	}
});
// <aside class="note">Updated today.</aside>
```

This also works for a new `text` node, which has no element otherwise.

`data.hChildren` throws, and other fields of `data` are dropped, except `directiveLabel`.

### Raw HTML

To insert HTML, such as an icon, use a `raw` node. picomark adds its `value` to the output without escaping it:

```ts
ctx.append(heading, {
	type: 'raw',
	value: '<svg>…</svg>'
});
```

Each `raw` node must be complete HTML. Don't insert half a tag or comment, and don't open an element in one node and close it in another. For example, `markdownToMarkdown` leaves out an unclosed block such as `<!--` or `<pre>` with content after it.

To wrap other nodes in an element, insert a node with `children` and set its `hName` instead, such as a `blockquote` with `hName: 'div'`.

#### Text from the document

Don't put text from the document in a `raw` node, because that text can then add its own HTML to the page, such as a script. For such text, use other nodes, which picomark escapes:

```ts
// Unsafe: `name` is from the document and can contain HTML
ctx.append(heading, { type: 'raw', value: `<strong>${name}</strong>` });

// Safe
ctx.append(heading, { type: 'strong', children: [name] });
```

Some elements, such as `<kbd>`, don't have their own node type. To insert one, use a `text` node, and set the element and its attributes in `data`:

```ts
ctx.append(heading, {
	type: 'text',
	value: name,
	data: {
		hName: 'kbd',
		hProperties: { title: name }
	}
});
```

picomark escapes attribute values, but [doesn't check them](#ctxsetattribute), so don't put text from the document in an attribute such as `href`, `onclick` or `style`. For links, use a `link` node, as picomark checks its `url`.

#### `raw` and `html` nodes

There are two node types for HTML: `raw` is for HTML that a plugin adds, and `html` is for HTML that was already in the document. They differ in a few ways:

| | `html` | `raw` |
| --- | --- | --- |
| Who wrote the HTML | The document | A plugin |
| Output of `markdownToHtml` | Text, or HTML with [`allowDangerousHtml`](options.md#allowdangeroushtml) | HTML |
| Visitor that gets the node | `html` | `raw` |
| Node in `markdownToMdast` | `html` | `html`, as mdast has no `raw` type |
| Node in `markdownToHast` | `text`, or `raw` with `allowDangerousHtml` | `raw` |

If you insert an `html` node, picomark treats it like HTML from the document, and escapes it unless [`allowDangerousHtml`](options.md#allowdangeroushtml) is on.

A plugin that needs all HTML must have both an `html` and a `raw` visitor. The same goes for `ctx.descendants`, which finds one type at a time.

In the result of `markdownToHast`, a `raw` node isn't always from a plugin: with `allowDangerousHtml`, HTML from the document is in `raw` nodes too, like in unified. If you pass that tree to `rehype-stringify`, turn on its `allowDangerousHtml` option. Otherwise, the HTML shows as text.

#### Changing `raw` nodes

To change a `raw` node, [replace](#ctxreplace) it with a new one. `ctx.set` throws an error, because the new value could contain text from the document. With `ctx.replace`, you decide again that the HTML is safe.

A `raw` visitor also gets the new node. If it replaces every node that it gets, it never finishes, so picomark stops it with an error. Replace the nodes in `after` instead, or check first if a node still needs the change:

```ts
for (const node of ctx.descendants(root, 'raw')) {
	ctx.replace(node, {
		type: 'raw',
		value: node.value.replace('<svg', '<svg aria-hidden="true"')
	});
}
```

## Errors

If a plugin makes a mistake, picomark throws an error that says what's wrong. The message starts with `picomark:`.

`TypeError` means that something has the wrong type or shape:

- The plugin has no `name`, has an unknown key, or one of its visitors isn't a function.
- A visitor returns a promise, for example because it's `async`.
- You pass a value that `ctx` doesn't accept, such as an unknown node type or a field that the node doesn't have.

`Error` means that the change isn't possible:

- You use a node after it was removed or replaced, or after the plugins have finished.
- You replace or remove the root, or insert something before or after it.
- Plugins never stop inserting nodes. See [common mistakes](writing-plugins.md#common-mistakes).
- The output is Markdown, and it can't hold a node you inserted. For example, frontmatter only works at the start of the document.

`RangeError` means that plugins read too much of the document, or that the output would get too big. See [limits](security.md#limits).

## TypeScript

All TypeScript types come from `@picomark/node` and `@picomark/browser`:

| Type | What it is |
| --- | --- |
| `Plugin` | A plugin |
| `Context` | `ctx` |
| `NodeView<'heading'>` | A view of one type of node. `NodeView` is a view of any node. |
| `NodeType` | The name of a node type, such as `'heading'` |
| `Visitor<'heading'>` | A visitor function |
| `Content` | What you can insert |
| `Position` | Where a node is in the source |
| `Syntax` | What a syntax plugin such as `math()` returns, for the `syntax` option |

In a visitor, TypeScript knows the fields of the node. Elsewhere, check `node.type` first. `'url' in node` doesn't help, as it's always true.

```ts
import type { Context, NodeType, NodeView } from '@picomark/node';

function isExternal(node: NodeView): boolean {
	return node.type === 'link' && node.url.startsWith('https://');
}

function count(root: NodeView, type: NodeType, ctx: Context): number {
	return [...ctx.descendants(root, type)].length;
}
```

## What isn't supported

Document plugins don't support:

- **Your own Markdown syntax.** The `syntax` option takes only picomark's [syntax plugins](plugins.md#syntax-plugins), and what's inside a `Syntax` can change in any release. Often you can [replace text](writing-plugins.md#replace-text) instead.
- **Changing the HTML tree.** Plugins work on the Markdown tree.
- **Async plugins.** Load what you need before you call picomark.

To learn how plugins work inside, see [the tree and plugins](architecture-tree.md).
