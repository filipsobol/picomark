# @picomark/vite

The `@picomark/vite` plugin lets you import Markdown files as HTML and frontmatter. The files are converted when [Vite](https://vite.dev) builds or serves them, so picomark isn't in your bundle.

```sh
npm install --save-dev @picomark/vite
```

It works with Vite 7 and 8.

## Usage

Add the plugin to your Vite config, then import Markdown files in your code:

**vite.config.ts**

```ts
import { markdown } from '@picomark/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [markdown()]
});
```

**page.md**

```md
---
title: Install
---

# Install

## Options
```

**main.ts**

```ts
import { html, frontmatter } from './page.md';

document.querySelector('main')!.innerHTML = html;

console.log(frontmatter);
// { kind: 'yaml', value: 'title: Install' }
```

- `html` is the HTML of the page.
- `frontmatter` is the raw YAML or TOML at the start of the file, so you can parse it with the library you prefer, or `null`.

Imports with a query, such as `./page.md?raw`, are left to Vite.

## Options

`markdown()` takes the options of `markdownToHtml`, such as [`plugins`](https://github.com/filipsobol/picomark/blob/main/docs/plugins.md), or [`allowDangerousHtml`](https://github.com/filipsobol/picomark/blob/main/docs/options.md#allowdangeroushtml) to keep HTML in the Markdown instead of showing it as text. See [all options](https://github.com/filipsobol/picomark/blob/main/docs/options.md).

```ts
import { headingIds } from '@picomark/plugin-heading-ids';

markdown({
	plugins: [headingIds()]
});
```

## Adding exports

To export more from each Markdown file, such as a table of contents from [`@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#rendering-it-yourself), pass a function that returns the options. It's called for each file, and everything you set on `page` becomes an export. This example uses the same `page.md` as above:

**vite.config.ts**

```ts
import { toc } from '@picomark/plugin-toc';
import { markdown } from '@picomark/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		markdown((page) => ({
			plugins: [
				toc({
					onEntries: (entries) => {
						page.toc = entries;
					}
				})
			]
		}))
	]
});
```

**main.ts**

```ts
import { html, toc } from './page.md';

console.log(toc);
// [
//   { depth: 1, text: 'Install', id: 'install' },
//   { depth: 2, text: 'Options', id: 'options' }
// ]
```

This isn't specific to `toc()`. [Your own plugins](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md) can set values on `page` directly. This example exports the text of the first heading as `title`:

```ts
markdown((page) => ({
	plugins: [
		{
			name: 'title',
			heading(node, ctx) {
				page.title ??= ctx.textContent(node);
			}
		}
	]
}));
```

Values are written as JSON, and names must be valid for variables and can't be `html` or `frontmatter`.

As the function runs for each file, do any slow setup outside it, so that it runs only once.

## TypeScript

If you use TypeScript, declare the Markdown files in a `.d.ts` file of your project:

```ts
declare module '*.md' {
	import type { MarkdownModule } from '@picomark/vite';

	export const html: MarkdownModule['html'];
	export const frontmatter: MarkdownModule['frontmatter'];
}
```

If you [add exports](#adding-exports), declare them there too, for example `export const toc: TocEntry[]` with the type from `@picomark/plugin-toc`.
