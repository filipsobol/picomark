# Differences from unified

For most documents, picomark gives you the same result as unified (remark and rehype). This page lists the differences you may notice. It doesn't cover every edge case, so compare the output on your own documents before you switch.

To move a project over, see the [migration guide](migrating.md). Some projects should stay on unified, or use only picomark's parser: see [how far to go](migrating.md#how-far-to-go).

## API

- **Functions instead of pipelines.** You call one function, such as `markdownToHtml(markdown)`. The migration guide shows [which function replaces which pipeline](migrating.md#step-2-replace-the-pipeline).
- **Different plugins.** remark and rehype plugins don't work in picomark's functions. There are [ready-made plugins](plugins.md) for common needs, and you can [write your own](writing-plugins.md).
- **GFM and frontmatter are on by default.** Turn them off with `{ gfm: false, frontmatter: false }`. In HTML to Markdown, GFM is always on.
- **Fewer options.** The [formatting options](options.md#formatting) have the same names and defaults as in `remark-stringify`, but there's no `fences`, `ruleRepetition` or `ruleSpaces`. Most options of other unified packages aren't supported either, such as `footnoteLabel` of `remark-rehype` or `singleTilde` of `remark-gfm`. picomark ignores options it doesn't know.
- **Limits.** picomark throws a `RangeError` if the output gets far too big or HTML is nested too deeply. Normal documents don't come close to these [limits](security.md#limits).
- **Trees can't be passed back in.** `markdownToMdast` and `markdownToHast` give you a syntax tree, but no function turns a tree into Markdown or HTML. If your code changes a tree first, make that change in a [plugin](writing-plugins.md), or pass the tree to `remark-stringify` or `rehype-stringify`.

Syntax trees have the same format as in unified. Positions and a few details differ in rare cases.

## HTML output

**Raw HTML shows as text,** while unified drops it. With [`allowDangerousHtml: true`](options.md#allowdangeroushtml), picomark keeps it, as unified does with its option of the same name. **Links to URLs such as `javascript:` always become plain text,** while unified keeps them. The same goes for `markdownToHast`.

The HTML has the same elements and attributes as in unified, including footnotes, tables and task lists. Some of it is written differently. Browsers show it the same way, but tests that compare HTML as strings can fail:

| | unified | picomark |
| --- | --- | --- |
| Line breaks, rules and images | `<br>`, `<hr>`, `<img src="a.png">` | `<br />`, `<hr />`, `<img src="a.png" />` |
| `&`, `<`, `>` and `"` in text | `&#x26;`, `&#x3C;`, `>`, `"` | `&amp;`, `&lt;`, `&gt;`, `&quot;` |
| End of the output | No line break | Line break |

picomark follows the CommonMark and GFM specs. Two details differ from the examples in the GFM spec, as they do in remark and on GitHub: task lists have class names, and `ftp://` addresses don't become links.

In a few unusual cases, picomark follows the specs or GitHub where remark doesn't.

## Markdown output

`markdownToMarkdown` writes nearly the same Markdown as `remark-stringify`. The differences are mostly in HTML to Markdown, where `htmlToMarkdown` leaves out some things that `rehype-remark` keeps:

- **HTML comments.** If an editor loads Markdown as HTML and saves it back, comments such as `<!-- toc -->` are lost.
- **Hidden elements,** with the `hidden` attribute or an inline `display: none`.
- **Links without visible content,** such as icons. If they have an `aria-label` or `title`, it becomes the link's text. Empty links to the same page (`#…`) are always left out.

Other HTML gives you cleaner Markdown:

| HTML | unified | picomark |
| --- | --- | --- |
| `Read <b>this </b>first` | `Read **this&#x20;**&#x66;irst` | `Read **this** first` |
| A list inside a list item | Blank lines between the items | No blank lines |
| `one<br>two` in a table cell | `one two` | `one<br>two` |
| `<a href="/x" aria-label="GitHub"><svg></svg></a>` | `[](/x)` | `[GitHub](/x)` |
| `<p>a <menuitem>b</menuitem></p>`, and other obsolete elements whose text browsers show | `a` | `a b` |
| `<b><p>one</p><p>two</p></b>` | `**one two**` | Two bold paragraphs |
| Tables with `role="presentation"` or another table in them | A table with plain text | The content, without the table |
| `<table>` with a `<caption>` | No caption | The caption as a paragraph before the table |
| `<iframe src="/x">` without a `title` | Nothing | `[/x](/x)` |
| Task lists from rich-text editors | `* \[x]`, with the text below it | `* [x] Done` |

You can't add handlers for HTML elements, as you can in `rehype-remark`. Change the result with a [plugin](writing-plugins.md), or the HTML before you convert it.
