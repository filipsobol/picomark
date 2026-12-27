# @picomark/eslint-parser

The `@picomark/eslint-parser` package makes linting Markdown with [ESLint](https://eslint.org) faster. It replaces the parser of the official [`@eslint/markdown`](https://github.com/eslint/markdown) plugin with picomark. The rules and their options stay the same.

```sh
npm install --save-dev @picomark/eslint-parser @eslint/markdown eslint
```

It works with `@eslint/markdown` 9 and Node.js 22.13+ or 24+.

## Usage

Wrap the `@eslint/markdown` plugin in `withPicomark` in your ESLint config:

**eslint.config.js**

```js
import markdown from '@eslint/markdown';
import { withPicomark } from '@picomark/eslint-parser';
import { defineConfig } from 'eslint/config';

export default defineConfig([
	{
		files: ['**/*.md'],
		plugins: { markdown: withPicomark(markdown) },
		extends: ['markdown/recommended'],
		language: 'markdown/gfm',
		languageOptions: { frontmatter: 'yaml' }
	}
]);
```

`withPicomark` returns a copy of the plugin and doesn't change the original. If your config uses the plugin in several places, use `withPicomark(markdown)` in all of them, as ESLint doesn't allow two different plugins with the same name.

Everything else works as described in the [`@eslint/markdown` docs](https://github.com/eslint/markdown#readme), including the `frontmatter` and `math` language options. The processor, which lints the code blocks in Markdown files, still uses the original parser, so it doesn't get faster.

## Speed

With picomark, linting all 67 Markdown files of the Node.js docs is about 8 times faster:

| Parser | Time |
| --- | ---: |
| Original | 2220 ms |
| picomark | 275 ms |

We measured this with the recommended rules of `@eslint/markdown` 9.1.0, as the median of several runs in the same process. The time doesn't include starting ESLint. Your speedup depends on your files and on the rules you use.

## Compatibility

We compared picomark with the original parser in two ways:

- **Real documents:** we linted 258 Markdown files from the Node.js docs, the Rust book and the READMEs of npm packages with all rules turned on. ESLint reported exactly the same messages with both parsers, also after we changed the files to Windows line endings.
- **ESLint's own tests:** 1856 of the 1866 tests of `@eslint/markdown` 9.1.0 pass with picomark. The other 10 fail because of the two differences below.

## Known differences

picomark gives the rules the same syntax tree as the original parser, except in rare cases. These two make tests of `@eslint/markdown` fail:

- **Reference links with a blank label (9 tests):** in `[foo][ ]`, the second pair of brackets has only spaces or line breaks in it. If `foo` is defined, picomark reads `[foo]` as a link and `[ ]` as text, while the original parser reads all of it as text. So `no-invalid-label-refs` doesn't report it, and `no-missing-label-refs` reports `Label reference '' not found` instead. To fix the error, write `[foo][]` or `[foo]`.
- **Escaped pipes in table links (1 test):** in a table, `no-bare-urls` doesn't report a URL that has an escaped pipe, such as `https://example.com/a\|b`. picomark reads `\|` as `|`, as GitHub does, so the URL is no longer the same as the text in the file.

## Using only the parser

ESLint [plans to add](https://github.com/eslint/rfcs/pull/152) a `languageOptions.parser` option to `@eslint/markdown`. The package also exports `parser`, which has the format from that proposal. The current version of `@eslint/markdown` ignores this option, so use `withPicomark` for now.
