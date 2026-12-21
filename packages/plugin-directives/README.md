# @picomark/plugin-directives

The `directives` plugin adds custom blocks, such as notes and warnings.

A block starts with `:::name` and ends with `:::`. After the name, you can add a `[label]` and `{attributes}`.

```sh
npm install @picomark/plugin-directives
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { directives } from '@picomark/plugin-directives';

const syntax = [
	directives({
		html: ({ name }) =>
			name === 'note'
				? { hName: 'aside', hProperties: { className: 'note' } }
				: undefined
	})
];

const html = markdownToHtml(markdown, { syntax });
```

**Input**

```md
:::note[Read *this*]
Hello
:::
```

**Output**

```html
<aside class="note">
	<p>Read <em>this</em></p>
	<p>Hello</p>
</aside>
```

The label becomes the first paragraph of the block, marked with `data.directiveLabel` in the syntax tree. To put a block inside another, give the outer one more colons:

```md
::::warning
:::note
Inside the warning
:::
::::
```

Pass the same `syntax` to `markdownToMarkdown` and `htmlToMarkdown`, so that they escape text that looks like a block.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `html` | none | Gets the `name` and `attributes` of a block, and returns its HTML element (`hName`) and HTML attributes (`hProperties`). Without it, or when it returns `undefined`, the block becomes a plain `<div>`. |

Attributes from the document, such as `{.wide #intro}`, appear in the HTML only if `html` returns them, for example as `hProperties: { className: attributes.class, id: attributes.id }`.

## Documents you don't trust

The name and attributes come from the document, so check them before you use them in `html`:

- Return only attributes you know to be safe. A document can set `onclick` or `style`.
- Compare `name` with the names you support. Don't use it directly as the element or as a key into a plain object, as `script` and `constructor` are valid names.

## What isn't supported

- **Text and leaf directives** (`:name` and `::name`) stay text. `markdownToMarkdown` and `htmlToMarkdown` don't escape them, so a parser that supports them would still read them as directives.
- **Titles without brackets:** `:::note Title` stays text. Write `:::note[Title]`.
- **More than 100 levels of nesting:** deeper blocks stay text.
- **White space at the edges of labels** is removed.
