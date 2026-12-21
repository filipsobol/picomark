# @picomark/plugin-external-links

The `externalLinks` plugin adds `rel` and `target` to links that leave your site.

```sh
npm install @picomark/plugin-external-links
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { externalLinks } from '@picomark/plugin-external-links';

const html = markdownToHtml(markdown, {
	plugins: [
		externalLinks({
			target: '_blank',
			rel: ['noopener', 'noreferrer']
		})
	]
});
```

**Input**

```md
[Docs](/docs) and [Example](https://example.com)
```

**Output**

```html
<p>
	<a href="/docs">Docs</a> and
	<a href="https://example.com" rel="noopener noreferrer" target="_blank">Example</a>
</p>
```

Links to a full URL, such as `https://example.com` or `//example.com`, count as external, even if they lead to your own site. Links such as `/docs` or `#usage` don't. To treat other protocols as external too, such as `mailto:`, add them to the [`protocols` option](#options).

It doesn't matter how the link is written in Markdown: `<https://example.com>`, `www.example.com` and `[text][label]` work too. Links written as HTML (`<a href="…">`) aren't changed.

The plugin does nothing in `markdownToMarkdown`, as Markdown links can't have these attributes.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `protocols` | `['http', 'https']` | Protocols that make a link external. Replaces the default, so to add `mailto`, pass `['http', 'https', 'mailto']`. |
| `rel` | `['nofollow']` | `rel` of external links, as a list or a space-separated string. `[]` sets none. |
| `target` | none | `target` of external links, such as `'_blank'`. |

When you set `target`, add `noopener` and `noreferrer` to `rel`, as the example does.

`rel` and `target` are the same for every external link. To add other attributes or skip some links, write a small [plugin](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md) with a `link` visitor. Reference links are marked after the walk, so change those in an `after` hook. If another plugin changes definitions in its own `after` hook, as `toc` does when it replaces a list that holds some, put `externalLinks` after it.
