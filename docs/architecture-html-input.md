# HTML input

This page explains how `htmlToMarkdown` and `htmlToMdast` turn HTML into a tree. After that, the tree is handled like any other tree: plugins run on it, and a [writer](architecture-markdown-output.md) makes the output.

## 1. Read

picomark doesn't parse HTML itself, because the rules are long and good parsers already exist. `read` in each package's `html-read.ts` uses one of these parsers, and copies the result into a `Hast` (`html/hast.ts`):

- `@picomark/node` uses `parse5`.
- `@picomark/browser` uses `DOMParser`, or reads a DOM node directly.

A `Hast` is a typed array, like the [arena](architecture-tree.md#the-arena). It keeps the elements, the text, and the few attributes that matter for Markdown. All code after this step is the same in both packages.

## 2. Collapse white space

Most line breaks and indentation in HTML don't show on the page. `minifyWhitespace` (`html/minify.ts`) removes the white space that a browser wouldn't show, before anything is converted. Otherwise, the Markdown would be full of stray spaces.

## 3. Convert

`Converter` (`html/converter.ts`) goes through the elements. A table, `HANDLER_GROUPS`, has a handler for each kind of element. An element without a handler is replaced by its content, so an unknown `<my-card>` doesn't lose its text. Elements that show nothing, such as `<script>`, have a handler that does nothing.

Larger handlers have their own files: `lists.ts`, `table.ts` and `forms.ts`.

### Loose text

HTML can mix text and blocks in one element, and Markdown can't. `wrap` (`html/wrap.ts`) puts each run of text in a paragraph. For example, `<div>a<p>b</p>c</div>` becomes three paragraphs: `a`, `b` and `c`.

## 4. Clean up

The converter leaves out some elements, such as password fields. The text before and after such an element is then in two separate nodes. `cleanup` (`html/cleanup.ts`) joins neighboring text nodes, and also neighboring nodes with the same formatting, such as bold. It also removes empty text and formatting, and white space at the edges of paragraphs. Then `collapseText` collapses white space again, because joined text can have two spaces in a row.

## What must stay true

- **Deep nesting throws an error.** The code for HTML input uses recursion, which the code for Markdown avoids. Recursion is only safe for HTML because `Hast` throws an error when elements are nested too deeply, before the converter runs.
- **The converter only sees the attributes in `ATTRIBUTES`** (`html/hast.ts`). `Hast` drops all others. If a handler needs another attribute, add it to that list.
- **HTML can grow while it's parsed.** An HTML parser opens an unclosed `<b>` again in each paragraph after it, with all its attributes. So a small file could become millions of elements. To prevent this, `read` in both packages must count each parsed element toward the [budget](architecture-packages.md#limits).
- **Saving again changes nothing.** Apps with rich-text editors turn Markdown into HTML for editing, and turn the HTML back into Markdown when the user saves. If the user changed nothing, the Markdown must stay the same. The HTML for testing this is in `packages/tests/fixtures/round-trip.ts`.
