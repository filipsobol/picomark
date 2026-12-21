<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# @picomark/node

`@picomark/node` is a fast Markdown processor for servers, build tools and scripts. Turn Markdown into HTML, customize it with plugins, or convert HTML back to Markdown.

```sh
npm install @picomark/node
```

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

picomark doesn't sanitize HTML. Sanitize the output before showing Markdown you don't trust.

For web apps, [`@picomark/browser`](https://www.npmjs.com/package/@picomark/browser) has the same functions and makes smaller bundles.

Documentation: [picomark.dev](https://picomark.dev) · Source: [github.com/filipsobol/picomark](https://github.com/filipsobol/picomark)
