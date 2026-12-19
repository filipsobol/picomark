# @picomark/vite

[Vite](https://vite.dev) plugin that imports Markdown files as HTML, a table of contents and frontmatter, with [picomark](https://github.com/filipsobol/picomark). The files are converted when Vite builds or serves them, so picomark isn't in your bundle.

```sh
npm install --save-dev @picomark/vite
```

It works with Vite 7 and 8.

## Usage

```ts
// vite.config.ts
import { markdown } from '@picomark/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [markdown()]
});
```

```ts
import { html, toc, frontmatter } from './page.md';

document.querySelector('main')!.innerHTML = html;

console.log(toc);
// [{ depth: 1, text: 'Install', id: 'install' }, { depth: 2, text: 'Options', id: 'options' }]

console.log(frontmatter);
// { kind: 'yaml', value: 'title: Install' }
```

- `html` is the HTML of the page, with an `id` on the headings.
- `toc` lists the headings, as [`onEntries` of `@picomark/plugin-toc`](https://github.com/filipsobol/picomark/tree/main/packages/plugin-toc#usage) does. Its `text` is plain text, so escape it when you build HTML strings by hand.
- `frontmatter` is the raw YAML or TOML at the start of the file, so you can parse it with the library you prefer, or `null`.

Imports with a query, such as `./page.md?raw`, are left to Vite.

picomark doesn't sanitize HTML. Import only Markdown you trust, or [sanitize the output](https://picomark.dev/docs/security#sanitizing).

## Options

`markdown()` takes the options of `markdownToHtml`, such as [`plugins`](https://picomark.dev/docs/plugins). See [all options](https://picomark.dev/docs/options).

```ts
import { headingIds } from '@picomark/plugin-heading-ids';

markdown({ plugins: [headingIds({ autolink: true })] });
```

## TypeScript

Declare the Markdown files in a `.d.ts` file of your project:

```ts
declare module '*.md' {
	import type { MarkdownModule } from '@picomark/vite';

	export const html: MarkdownModule['html'];
	export const toc: MarkdownModule['toc'];
	export const frontmatter: MarkdownModule['frontmatter'];
}
```
