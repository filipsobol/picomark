<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# @picomark/node

`@picomark/node` is a fast and safe Markdown processor for servers, build tools and scripts. Turn Markdown into HTML that's safe by default, customize it with plugins, or convert HTML back to Markdown.

```sh
npm install @picomark/node
```

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

For web apps, [`@picomark/browser`](https://www.npmjs.com/package/@picomark/browser) has the same functions and makes smaller bundles.

Documentation: [picomark.dev](https://picomark.dev) · Source: [github.com/filipsobol/picomark](https://github.com/filipsobol/picomark)
