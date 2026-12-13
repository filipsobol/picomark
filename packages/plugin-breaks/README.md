# @picomark/plugin-breaks

[picomark](https://github.com/filipsobol/picomark) plugin that turns every line break inside a paragraph into `<br />`, as in GitHub comments and chat messages.

```sh
npm install @picomark/plugin-breaks
```

## Usage

It works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { breaks } from '@picomark/plugin-breaks';

markdownToHtml('Roses are red\nViolets are *blue*', { plugins: [breaks()] });
// '<p>Roses are red<br />\nViolets are <em>blue</em></p>\n'
```

It changes every soft line break in text, including the lines of a setext heading and text in emphasis or links. Spaces around the line break are dropped, as without the plugin. Code, inline code, raw HTML and image alt text stay as written. A carriage return written as `&#13;` isn't a line break, so it stays in the text.

In `markdownToMdast` each line break becomes a `break` node, which `markdownToHast` renders as a `br` element and `markdownToMarkdown` writes as a backslash at the end of the line (`a\` followed by a newline).
