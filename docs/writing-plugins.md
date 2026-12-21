# Writing plugins

A picomark plugin changes the parsed document before it's written: it can add attributes, rewrite links, or insert and remove content. This page gets you started. The [plugin API](plugin-api.md) lists every method, node type and error.

Before you write one, check the [ready-made plugins](plugins.md).

## Your first plugin

A plugin is an object with a `name` and functions named after the nodes they handle, called visitors. This example adds `loading="lazy"` to each image, so browsers load it only when it's about to be visible:

**Setup**

```ts
import { markdownToHtml, type Plugin } from '@picomark/node';

const lazyImages: Plugin = {
	name: 'lazy-images',
	image(node, ctx) {
		ctx.setAttribute(node, 'loading', 'lazy');
	}
};

const html = markdownToHtml(markdown, {
	plugins: [lazyImages]
});
```

**Input**

```md
![Cat](cat.png)
```

**Output**

```html
<p><img src="cat.png" alt="Cat" loading="lazy" /></p>
```

- `node` is read-only. It has the fields of its type, such as `depth` of a heading or `url` of a link. See [node types](plugin-api.md#node-types).
- `ctx` reads and changes the document.

To see which nodes your Markdown has, print its tree:

```ts
import { markdownToMdast } from '@picomark/node';

const tree = markdownToMdast('# Hello *world*', { position: false });

console.log(JSON.stringify(tree, null, 2));
```

The same plugin works in `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast`, `htmlToMarkdown` and `htmlToMdast`, but not in `/lite` and `/html/lite`. Attributes only show in HTML and trees.

## Visitor or hook?

A plugin can also have two hooks, `before` and `after`. They run once for each document, and get the root.

| Use | When |
| --- | --- |
| A visitor | Each node can be handled on its own. This is the usual choice. |
| `after` | You need the whole document in its final order, such as for a table of contents, or you wrap nodes in others. |
| `before` | Something must be ready before the visitors run, such as a value from the frontmatter or a counter set back to 0. |

In a hook, find nodes with `ctx.descendants(root, 'heading')`.

With several plugins, picomark doesn't run one after the other over the whole document. It goes through the nodes once, and calls the visitors of all plugins for each. So if your plugin needs what another one did to the whole document, use `after`, and put your plugin last. See [order](plugin-api.md#order).

## Common mistakes

These mistakes are easy to make when you write a plugin.

**A visitor that triggers itself.** Nodes that you insert are visited too. If an `image` visitor puts each image in a link, the image inside the link is visited again and gets its own link, and so on until picomark throws an error. Wrap nodes in `after` instead, as in this example:

**Setup**

```ts
import { markdownToHtml, type Plugin } from '@picomark/node';

const linkImages: Plugin = {
	name: 'link-images',
	// As an `image` visitor, this would never end.
	after(root, ctx) {
		for (const image of ctx.descendants(root, 'image')) {
			ctx.replace(image, {
				type: 'link',
				url: image.url,
				children: [image]
			});
		}
	}
};

const html = markdownToHtml(markdown, {
	plugins: [linkImages]
});
```

**Input**

```md
![Cat](cat.png)
```

**Output**

```html
<p>
	<a href="cat.png"><img src="cat.png" alt="Cat" /></a>
</p>
```

**State that leaks into the next document.** A plugin object can be used for many documents. Reset counters and lists in `before`:

```ts
import type { Plugin } from '@picomark/node';

function numberHeadings(): Plugin {
	let count = 0;

	return {
		name: 'number-headings',
		before() {
			count = 0;
		},
		heading(node, ctx) {
			count++;
			ctx.prepend(node, `${count}. `);
		}
	};
}
```

**Only half of the links.** `[text][label]` is a `linkReference`, not a `link`. Its URL is in a `definition`. To change the URL of every link, add a `definition` visitor too.

**Text from the document in HTML.** The `value` of an `html` node is written as it is. Insert text as a string instead, so picomark escapes it.

**Using a node later.** Nodes work only while the plugins run. Copy what you need, such as `node.url`, instead of keeping the node.

## Recipes

### Replace text

Plugins can't add Markdown syntax, but they can find a pattern in `text` nodes and replace it. This example turns `@mentions` into links:

**Setup**

```ts
import {
	markdownToHtml,
	type Context,
	type NodeView,
	type Plugin
} from '@picomark/node';

const mentions: Plugin = {
	name: 'mentions',
	text(node, ctx) {
		// The group keeps the mentions in the result: ['Thanks ', '@ana', '!'].
		const parts = node.value.split(/(?<!\w)(@\w+)/);

		// Links can't contain links.
		// This also skips the text of the links that we insert.
		if (parts.length === 1 || isInLink(node, ctx)) {
			return;
		}

		ctx.replace(
			node,
			parts
				// Every second part is a mention.
				.map((part, index) =>
					index % 2 === 1
						? {
								type: 'link',
								url: `/users/${part.slice(1)}`,
								children: [part]
							}
						: part
				)
				.filter((part) => part !== '')
		);
	}
};

function isInLink(node: NodeView, ctx: Context): boolean {
	for (let parent = ctx.parent(node); parent; parent = ctx.parent(parent)) {
		if (parent.type === 'link' || parent.type === 'linkReference') {
			return true;
		}
	}

	return false;
}

const html = markdownToHtml(markdown, {
	plugins: [mentions]
});
```

**Input**

```md
Thanks @ana!
```

**Output**

```html
<p>Thanks <a href="/users/ana">@ana</a>!</p>
```

Code isn't affected, as it's in `code` and `inlineCode` nodes.

### Rewrite links during HTML → Markdown

Plugins also work in `htmlToMarkdown`. This example changes `http:` links to `https:`:

**Setup**

```ts
import { htmlToMarkdown } from '@picomark/node/html';
import type { Plugin } from '@picomark/node';

const upgradeHttps: Plugin = {
	name: 'upgrade-https',
	link(node, ctx) {
		ctx.set(node, 'url', node.url.replace(/^http:/, 'https:'));
	}
};

const markdown = htmlToMarkdown(html, {
	plugins: [upgradeHttps],
	position: false // skip position tracking when unused (faster)
});
```

**Input**

```html
<p><a href="http://example.com">Docs</a></p>
```

**Output**

```md
[Docs](https://example.com)
```

### Edit frontmatter

In trees, frontmatter is a `yaml` or `toml` node with a raw `value` string. This plugin adds an `updated` date to YAML:

**Setup**

```ts
import { markdownToMarkdown, type Plugin } from '@picomark/node';

const stampFrontmatter: Plugin = {
	name: 'stamp-frontmatter',
	yaml(node, ctx) {
		ctx.set(node, 'value', `${node.value}\nupdated: 2026-12-07`);
	}
};

const result = markdownToMarkdown(markdown, {
	plugins: [stampFrontmatter]
});
```

**Input**

```md
---
title: Hello
---

Body
```

**Output**

```md
---
title: Hello
updated: 2026-12-07
---

Body
```

## Plain trees (`markdownToMdast` and `markdownToHast`)

To inspect a document or render it yourself, get its tree as plain objects. `markdownToMdast` returns the Markdown tree (mdast), and `markdownToHast` returns the HTML tree (hast):

```ts
import { markdownToHast, markdownToMdast } from '@picomark/node';

markdownToMdast('# Hello').children[0].type; // 'heading'
markdownToHast('# Hello').children[0].tagName; // 'h1'
```

Both take the [Markdown syntax options](options.md#markdown-syntax) and [`plugins`](options.md#plugins). If you don't need to know where each node is in the source, set [`position: false`](options.md#position), which is faster.

You can also pass the trees to remark and rehype utilities:

- If you use `rehype-stringify`, turn on its `allowDangerousHtml` option. Otherwise, HTML tags in the Markdown show up as text on the page.
- If you use TypeScript, you may have to cast the tree. picomark's types are simpler than those of `@types/mdast` and `@types/hast`. If a utility expects those, write `mdast as unknown as Root`.

## Existing remark and rehype plugins

The `plugins` option takes only picomark plugins. While you migrate, you can keep your remark and rehype plugins in a unified pipeline that uses picomark's parser. See the [migration guide](migrating.md).
