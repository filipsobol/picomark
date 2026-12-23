# @picomark/plugin-math

The `math` plugin lets you write formulas as `$…$` in text, or as blocks between `$$` lines. The [`mathml` plugin](#mathml) keeps formulas that are written as MathML intact.

```sh
npm install @picomark/plugin-math
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { math } from '@picomark/plugin-math';

markdownToHtml('$x^2$', {
	syntax: [math()]
});
// '<p><code class="language-math math-inline">x^2</code></p>\n'
```

## Displaying formulas

picomark finds the formulas but doesn't draw them: the HTML holds their LaTeX source in `<code>` elements. To draw them in the browser, add KaTeX and its stylesheet to your page, and call it for each formula:

```ts
import katex from 'katex';
import 'katex/dist/katex.min.css';

for (const element of document.querySelectorAll('code.language-math')) {
	const displayMode = element.classList.contains('math-display');
	const formula = document.createElement(displayMode ? 'div' : 'span');

	katex.render(element.textContent ?? '', formula, {
		displayMode,
		throwOnError: false
	});

	// Blocks are in a `<pre>`, which would style them as code.
	(element.closest('pre') ?? element).replaceWith(formula);
}
```

KaTeX's auto-render extension doesn't find these formulas, as it skips `<code>` elements. On a server, you can run `rehype-katex` on the tree from `markdownToHast` instead.

## Dollar signs in text

A single `$` can start a formula, so `$5 and $6` would turn into one. Write prices with a backslash: `\$5 and \$6`. `markdownToMarkdown` and `htmlToMarkdown` add the backslashes for you if you pass them the same `syntax`.

## Good to know

- In table cells, `\|` in a formula becomes `|`. Write LaTeX's double bar as `\Vert` there.
- A `$…$` formula that goes over several lines loses the indentation of its lines, and `markdownToMarkdown` can put it on one line. Use a block for formulas with `%` comments.

## MathML

MathML is a set of HTML elements for formulas, which browsers can display without a library. LLMs often write formulas this way, for example in HTML tables. Without a plugin, Markdown inside them is parsed too, so two `*` in a formula turn into emphasis, and a blank line can cut a table in half.

The `mathml` plugin leaves everything in `<math>…</math>` as it's written:

```ts
import { markdownToHtml } from '@picomark/node';
import { mathml } from '@picomark/plugin-math';

markdownToHtml('<math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math>', {
	allowDangerousHtml: true,
	syntax: [mathml()]
});
// '<p><math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mi>c</mi></math></p>\n'
```

To use both kinds of formulas in one document, pass both plugins: `syntax: [math(), mathml()]`.

Pass `mathml()` to `markdownToMarkdown` too if your documents have such formulas. Otherwise, it can add backslashes to them: `<mo>*</mo>` becomes `<mo>\*</mo>`.

> [!WARNING]
> Formulas are raw HTML, so they show as text unless you set `allowDangerousHtml: true`. That option keeps all other raw HTML too, and the plugin doesn't check what's in a formula. If you don't trust the Markdown, [sanitize the output](https://picomark.dev/docs/security#sanitizing).

A few rules of Markdown still apply to formulas:

- **In a paragraph,** a blank line in a formula ends the paragraph. A line that starts with `- ` starts a list, and a line of only `=` makes a heading. In HTML blocks, such as `<table>` or `<div>`, formulas can have such lines, as long as their `</math>` is there.
- **In Markdown tables,** write `|` in a formula as `\|`.
- **A `<math>` without `</math>`** takes the rest of its paragraph, as the formula may still be being written. To mention the element in text, write it as code: `` `<math>` ``.
