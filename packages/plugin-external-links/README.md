# @picomark/plugin-external-links

[picomark](https://github.com/filipsobol/picomark) plugin that adds `rel` and `target` to links that leave your site.

```sh
npm install @picomark/plugin-external-links
```

## Usage

It works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { externalLinks } from '@picomark/plugin-external-links';

markdownToHtml('[Docs](/docs) and [Example](https://example.com)', {
	plugins: [externalLinks({ target: '_blank', rel: ['noopener', 'noreferrer'] })],
});
// '<p><a href="/docs">Docs</a> and <a href="https://example.com" rel="noopener noreferrer" target="_blank">Example</a></p>\n'
```

A link is external when its URL starts with `//` or with one of `protocols`, in any case, so `HTTPS://example.com` is external too, as it is in browsers. Other links are left as they are. This includes autolinks (`<https://example.com>`, `www.example.com`) and reference links whose definition is external. Links in raw HTML are left as written. `markdownToMarkdown` ignores the attributes.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `protocols` | `['http', 'https']` | Protocols that make a link external. Replaces the default, so to add `mailto`, pass `['http', 'https', 'mailto']`. |
| `rel` | `['nofollow']` | `rel` of external links, as a list or a space-separated string. `[]` sets none. |
| `target` | none | `target` of external links, such as `'_blank'`. |

When you set `target`, add `noopener` and `noreferrer` to `rel`, as the example does.

`rel` and `target` are the same for every external link. To add other attributes or skip some links, write a small [plugin](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md) with a `link` visitor. Reference links are marked after the walk, so change those in an `after` hook. If another plugin changes definitions in its own `after` hook, as `toc` does when it replaces a section that holds some, put `externalLinks` after it.
