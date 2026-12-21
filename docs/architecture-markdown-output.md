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

`renderMarkdown` (`markdown/writer.ts`) works in two steps: `normalize` fixes the tree, and `MarkdownWriter` writes it. `markdownSettings` (`markdown/options.ts`) has already checked the options, before anything was parsed.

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

`#between` decides what goes between two blocks. That's usually a blank line, or a single line ending in a tight list. Some pairs of blocks need more care. For example, a paragraph right after another paragraph would join it. So there's always a blank line between two paragraphs, even in a tight list.

### 3. Write text

`#phrasing` writes the content of a paragraph, heading or table cell. Text goes through `safe` (`markdown/escape.ts`), which adds backslashes.

Whether a character needs a backslash depends on where the text is. For example, a `#` only matters at the start of a line, and a `|` mostly matters in a table. So the escaping rules are a list of patterns, each with the places where it applies. The writer keeps track of where it is. The first time a combination of places comes up, `Unsafe` builds one regular expression for it. To escape something new, add a pattern.

A backslash isn't always enough. For example, `**Tip 💡**text` isn't bold in CommonMark, because of the emoji before the closing `**`. `markdown/attention.ts` checks the characters around each marker. When it has to, it writes a character as a character reference: `**Tip 💡**&#x74;ext`.

After that, `guardLines` (`markdown/text.ts`) checks that no line of a paragraph starts another block. A plugin can insert HTML that contains line breaks, so the escaping of text alone can't prevent this.

## Tables

`markdown/table.ts` lines up the pipes. In a table with many rows, one very long cell could make the output huge, so alignment has a budget of its own. If a table would go over that budget, it's written without alignment, instead of throwing an error. The padding is only for looks.

## What must stay true

- **Both rules above must hold for any tree.** Fuzzers check them with Markdown, HTML and trees that plugins build. After a change here, run `pnpm fuzz --only markdown,html,trees,idempotent,escape`. A change here also needs a [security review](development.md#making-changes).
- **Other parsers read this Markdown too.** Output that only picomark reads correctly isn't enough.
- **The writer must know which syntax is in use.** For example, with `gfm: false`, it doesn't escape bare URLs. Text that a syntax plugin would read differently is only escaped if that plugin is in the `syntax` option.
- **Recursion only inside text.** Blocks use a stack. Links, bold, emphasis and strikethrough may use recursion. `normalize` never leaves one of them inside another of the same kind, so they're at most four levels deep.
