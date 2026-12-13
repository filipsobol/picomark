# @picomark/plugin-math

Math for [picomark](https://github.com/filipsobol/picomark): write formulas as `$…$` in text, or as blocks between `$$` lines.

```sh
npm install @picomark/plugin-math
```

## Usage

It works with both `@picomark/node` and `@picomark/browser`.

```ts
import { markdownToHtml } from '@picomark/node';
import { math } from '@picomark/plugin-math';

markdownToHtml('$x^2$', { syntax: [math()] });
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

	katex.render(element.textContent ?? '', formula, { displayMode, throwOnError: false });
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
