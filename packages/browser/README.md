<p align="center">
  <img src="https://raw.githubusercontent.com/filipsobol/picomark/main/docs/public/logo.svg" alt="picomark" width="84" height="84" />
</p>

# @picomark/browser

`@picomark/browser` is a fast Markdown processor for browsers. Turn Markdown into HTML, customize it with plugins, or convert HTML and DOM nodes back to Markdown. It uses the browser's own HTML parser, so your users download less.

```sh
npm install @picomark/browser
```

```ts
import { markdownToHtml } from '@picomark/browser';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```

picomark doesn't sanitize HTML. Sanitize the output before showing Markdown you don't trust.

`@picomark/browser` needs a DOM, so it doesn't work in Web Workers. Use [`@picomark/node`](https://www.npmjs.com/package/@picomark/node) there.

Documentation: [picomark.dev](https://picomark.dev) · Source: [github.com/filipsobol/picomark](https://github.com/filipsobol/picomark)
