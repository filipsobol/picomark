# Options

Pass options as the second argument: `markdownToHtml(markdown, { gfm: false })`.

| Option | Default | What it does | Works in |
| --- | --- | --- | --- |
| `gfm` | `true` | GitHub Flavored Markdown: tables, task lists, strikethrough, literal autolinks (bare URLs and `www.`) and footnotes | `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast` |
| `frontmatter` | `true` | Recognizes YAML (`---`) and TOML (`+++`) frontmatter. `markdownToHtml` leaves it out of the HTML. | `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast` |
| `breaks` | `false` | Turns soft line breaks in text into `<br />` | `markdownToHtml`, `markdownToMarkdown`, `markdownToMdast`, `markdownToHast` |
| `plugins` | none | [Document plugins](plugins.md) to run, in order | Everything except `lite`, `html/lite` and `frontmatter()` |
| `syntax` | none | Extra Markdown syntax to turn on | Everything except `htmlToMdast` and `frontmatter()` |
| `tagFilter` | `false` | GFM's tag filter: escapes `<script>`, `<style>`, `<iframe>` and a few other raw HTML tags. It isn't a sanitizer. | `markdownToHtml` |
| `position` | `true` | Adds source positions to nodes. Turn it off for more speed. | `markdownToMdast`, `markdownToHast`, and `htmlToMdast` and `htmlToMarkdown` from `@picomark/node/html` |

For plain CommonMark, pass `{ gfm: false, frontmatter: false }`.

## Formatting

`markdownToMarkdown` and `htmlToMarkdown` also take formatting options, with the same names and defaults as in `remark-stringify` and `remark-gfm`:

| Option | Default | What it does |
| --- | --- | --- |
| `bullet` | `'*'` | Marker of bullet lists: `'*'`, `'+'` or `'-'` |
| `bulletOther` | `'-'`, or `'*'` if `bullet` isn't `'*'` | Marker of a bullet list right after another one |
| `bulletOrdered` | `'.'` | Marker after list numbers: `'.'` or `')'` |
| `incrementListMarker` | `true` | Counts list numbers up. `false` repeats the first number. |
| `listItemIndent` | `'one'` | Indentation of list items: `'one'` space, a `'tab'` stop, or `'mixed'` (a tab stop only in loose lists and spread items) |
| `emphasis` | `'*'` | Marker of emphasis: `'*'` or `'_'` |
| `strong` | `'*'` | Marker of strong text: `'*'` or `'_'` |
| `fence` | `` '`' `` | Marker of code fences: `` '`' `` or `'~'` |
| `rule` | `'*'` | Marker of thematic breaks: `'*'`, `'-'` or `'_'` |
| `quote` | `'"'` | Quotes around link titles: `'"'` or `"'"` |
| `setext` | `false` | Underlines headings 1 and 2 instead of using `#` |
| `closeAtx` | `false` | Adds closing `#`s to headings |
| `resourceLink` | `false` | Always writes `[text](url)`, never `<url>` |
| `tightDefinitions` | `false` | No blank lines between link definitions |
| `firstLineBlank` | `false` | Starts footnote content on its own line |
| `tableCellPadding` | `true` | Spaces between pipes and cell content |
| `tablePipeAlign` | `true` | Lines up the pipes of tables |
| `stringLength` | `value => value.length` | Measures text to line up pipes, for example for wide characters |
