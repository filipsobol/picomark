# @picomark/plugin-cjk

The `cjk` plugin makes bold, italic and strikethrough work next to punctuation in Chinese, Japanese and Korean text.

By Markdown's rules, `**` can't always start or end bold text next to punctuation if there's no space on its other side. Chinese and Japanese don't put spaces between words, and Korean adds endings directly to words. So the `**` in `**この文は重要です。**次` (Japanese for "**This sentence is important.** Next") shows as text, unless you add a space after it.

```sh
npm install @picomark/plugin-cjk
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { cjk } from '@picomark/plugin-cjk';

markdownToHtml('**この文は重要です。**次', {
	syntax: [cjk()]
});
// '<p><strong>この文は重要です。</strong>次</p>\n'
```

The plugin doesn't change `_`, because names such as `売上_2026_最終` (Japanese for `sales_2026_final`) would turn italic. Use `*` for italic text without spaces around it.

## Markdown output

Pass `cjk()` to `markdownToMarkdown` too. Otherwise, it treats these `**` as normal text and adds backslashes to them.

In `htmlToMarkdown`, use the plugin only if everything that reads the Markdown supports these rules. With the plugin, you get `これは**「重要」**です` (Japanese for "This is **'important'**"). Without it, you get `これ&#x306F;**「重要」**&#x3067;す`, which is harder to read, but bold in every Markdown parser.
