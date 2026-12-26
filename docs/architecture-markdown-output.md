# Markdown output

This page explains how `markdownToMarkdown` and `htmlToMarkdown` write a tree as Markdown.

Writing Markdown is harder than it looks, because almost any text can turn into markup. For example, a paragraph with the text `# not a heading` becomes a heading, unless the writer adds a backslash:

```ts
const edit: Plugin = {
	name: 'edit',
	text: (node, ctx) => ctx.set(node, 'value', '# not a heading')
};

markdownToMarkdown('Hello', {
	plugins: [edit]
});
// '\\# not a heading\n'
```

Most of the code that writes Markdown exists to follow two rules:

1. **Text must never come back as markup.** Otherwise, text that a user typed could turn into a link or into live HTML.
2. **Reading the Markdown back must give the same tree,** apart from what Markdown can't express. Saving a document twice must give the same file.

The code follows `remark-stringify`, and uses the same names for its options. It escapes more than `remark-stringify` in the cases where less escaping would break these rules.

## From a tree to text

`renderMarkdown` (`markdown/writer.ts`) works in two steps: `normalize` fixes the tree, and `MarkdownWriter` writes it.

### 1. Normalize

HTML and plugins can make trees that Markdown can't express, such as a quote inside bold text, or a list without items. `normalize` (`markdown/normalize.ts`) changes them into trees that Markdown can express:

| In the tree | Becomes |
| --- | --- |
| Text directly in a list | A list item with a paragraph |
| Bold text in bold text | One bold text |
| A quote inside bold text | Its text, in bold |
| `**a **` with a space at the end | `**a**`, with the space after it |
| Empty paragraphs and lists | Nothing |

The writer relies on these changes. For example, it knows that bold text never contains bold text, so it doesn't need a rule for that case. If the writer needs a special case for an odd tree, `normalize` is often a better place for it.

### 2. Write blocks

`#flow` writes everything that contains blocks: the document, quotes, lists, list items, footnotes and directives. It uses a stack instead of recursion. Each line gets its whole prefix, such as `> ` and spaces, when it's written. So a finished block never needs to be indented again. Indenting it again at each level would take quadratic time.

`between` (`markdown/spacing.ts`) decides what goes between two blocks. That's usually a blank line. In a tight list, which has no blank lines between its items, it's usually a single line ending. But some blocks would take in the first line of the next block. For example, two paragraphs without a blank line between them would become one. So there's always a blank line between two paragraphs, even in a tight list. One such blank line makes a tight list or list item loose, so the writer then puts blank lines between all of its blocks (`loosens`).

Two functions decide this. `startOf` says how a block starts, for example as text or as a table. `takesIn` says which of these starts the block before it would take in, by what is still open at its end. If you add a block that isn't between fences, check both. Also add it to the table of all pairs in `markdown.test.ts`.

### 3. Write text

`#phrasing` writes the content of a paragraph, heading or table cell. Text goes through `safe` (`markdown/escape.ts`), which adds backslashes.

Whether a character needs a backslash depends on where the text is. For example, a `#` only matters at the start of a line, and a `|` mostly matters in a table. So the escaping rules are a list of patterns, each with the places where it applies. The writer keeps track of where it is. The first time a combination of places comes up, `Unsafe` builds one regular expression for it. To escape something new, add a pattern.

A backslash isn't always enough. For example, `**Tip 💡**text` isn't bold in CommonMark, because of the emoji before the closing `**`. `markdown/attention.ts` checks the characters around each marker. When it has to, it writes a character as a character reference: `**Tip 💡**&#x74;ext`.

After that, `guardLines` (`markdown/text.ts`) makes sure that no line of a paragraph starts another block. Escaping the text isn't enough, because a paragraph can also contain HTML from a plugin, with line breaks in it.

## What must stay true

- **Text never comes back as markup, and the Markdown reads back as the same tree.** These two rules from the start of the page must hold for any tree. Fuzzers check them with Markdown, HTML and trees that plugins build. After you change the writer, run `pnpm fuzz --only markdown,remark,html,trees,idempotent,escape`. The change also needs a [security review](development.md#making-changes).
- **Other parsers must read the Markdown correctly too.** The Markdown must follow the CommonMark and GFM specs, and GitHub and remark must read it the same way as picomark. The one exception: some parsers link email addresses and URLs in plain text, even though picomark escapes them. Preventing that would make the Markdown much harder to read.
- **The writer only escapes syntax that's turned on.** For example, with `gfm: false`, it doesn't escape bare URLs. It escapes a `$` that could start math only if the math plugin is in the `syntax` option.
- **No recursion for blocks.** Blocks can nest thousands of levels deep, so the writer uses a stack for them. Links, bold, emphasis and strikethrough may use recursion. `normalize` never leaves one of them inside another of the same kind, so they're at most four levels deep.
