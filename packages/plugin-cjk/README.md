# @picomark/plugin-cjk

The `cjk` plugin makes bold, italic and strikethrough work next to punctuation in Chinese, Japanese and Korean text.

By Markdown's rules, `**` can't always start or end bold text next to punctuation. The rules expect spaces between words, which Chinese and Japanese don't have. So the `**` in `**この文は重要です。**次` shows as text, unless you add a space after it. LLMs often write such text.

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

If you use `markdownToMarkdown` or `htmlToMarkdown`, pass `cjk()` to them too. They then write bold text as `これは**「重要」**です`, which only parsers with these rules read as bold. Without the plugin, `htmlToMarkdown` writes `これ&#x306F;**「重要」**&#x3067;す`, which every Markdown parser reads as bold. So leave the plugin out of `htmlToMarkdown` if other tools read your Markdown.

## Good to know

- The plugin changes `*` and `~`, but not `_`. Use `*` for italic text next to Chinese, Japanese and Korean characters.
- Text without such characters renders the same with and without the plugin.
- The rules are those of [markdown-cjk-friendly](https://github.com/tats-u/markdown-cjk-friendly), which `remark-cjk-friendly` uses too. Only rare cases with invisible characters differ.
