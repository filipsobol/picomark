Install it from npm:

```sh
npm install @picomark/node
```

Then turn Markdown into HTML:

```ts
import { markdownToHtml } from '@picomark/node';

markdownToHtml('# **Hello** world!');
// '<h1><strong>Hello</strong> world!</h1>\n'
```
