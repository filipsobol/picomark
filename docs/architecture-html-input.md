# HTML input

This page explains how `htmlToMarkdown` and `htmlToMdast` turn HTML into a tree. After that, the tree is handled like any other tree: plugins run on it, and a [writer](architecture-markdown-output.md) makes the output.

Much of this code is a translation of `hast-util-to-mdast`, which `rehype-remark` uses. Comments that start with "Unlike" mark the places where picomark differs on purpose.

## 1. Read

picomark doesn't parse HTML itself, because the rules are long and good parsers already exist. `read` in each package's `html-read.ts` uses one of these parsers, and copies the result into a `Hast` (`html/hast.ts`):

- `packages/node/src/html-read.ts` uses `parse5`. It asks `parse5` for positions only if a plugin or the result can show them, because positions make parsing slower.
- `packages/browser/src/html-read.ts` uses `DOMParser`, or reads a DOM node directly.

A `Hast` is a typed array, like the [arena](architecture-tree.md#the-arena). It keeps the elements, the text, and the few attributes that matter for Markdown. All code after this step is the same in both packages.

Reading a DOM node has a trap. In a form with a field named `attributes`, `form.attributes` returns that field, not the attributes of the form. A page could use this to confuse the converter. So `dom` reads the browser's original getters once, and the reader calls those.

## 2. Collapse white space

Most line breaks and indentation in HTML don't show on the page. `minifyWhitespace` (`html/minify.ts`) removes the white space that a browser wouldn't show, before anything is converted. Otherwise, the Markdown would be full of stray spaces.

## 3. Convert

`Converter` (`html/converter.ts`) goes through the elements. A table, `HANDLER_GROUPS`, has a handler for each kind of element. An element without a handler is replaced by its content, so an unknown `<my-card>` doesn't lose its text. Elements that show nothing, such as `<script>`, have a handler that does nothing.

Larger handlers have their own files: `lists.ts`, `table.ts` and `forms.ts`.

### Loose text

HTML can mix text and blocks in one element, and Markdown can't. `wrap` (`html/wrap.ts`) puts each run of text in a paragraph. For example, `<div>a<p>b</p>c</div>` becomes three paragraphs: `a`, `b` and `c`.

A link around blocks is split, so that each paragraph inside gets its own link.

## 4. Clean up

Elements that the converter leaves out, such as a password field, can leave gaps. `cleanup` (`html/cleanup.ts`) joins neighbors of the same kind, trims the edges of paragraphs, and removes empty nodes. Then `collapseText` collapses spaces again, because joined text can have new ones.

## What must stay true

- **Deep nesting throws an error.** Unlike the Markdown code, this code uses recursion. Recursion is only safe because `Hast` rejects HTML that's nested too deeply, before the converter runs.
- **The converter only sees attributes that are in the list.** `Hast` drops every attribute that isn't in `ATTRIBUTES` (`html/hast.ts`). If a handler doesn't see an attribute, look there first.
- **HTML can grow while it's parsed.** An HTML parser opens an unclosed `<b>` again in each paragraph after it, with all its attributes. So a small file could become millions of elements. To prevent this, each element spends from the [budget](architecture-packages.md#limits). With `parse5`, an element spends as soon as it's created. A browser can't be stopped while it parses, so the browser package counts the elements afterwards.
- **Links never become more dangerous.** A `<base href="javascript:…">` would turn every relative link into a script. So the converter only uses a base URL that starts with `http:` or `https:`.
- **Saving again changes nothing.** Apps with rich-text editors turn Markdown into HTML for editing, and turn the HTML back into Markdown when the user saves. `packages/tests/fixtures/round-trip.ts` tests this round trip with HTML shaped like what rich-text editors save.
