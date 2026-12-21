# @picomark/plugin-alerts

The `alerts` plugin turns blockquotes that start with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` into callout boxes, with the same HTML as GitHub.

```sh
npm install @picomark/plugin-alerts
```

## Usage

The plugin works with both `@picomark/node` and `@picomark/browser`.

**Setup**

```ts
import { markdownToHtml } from '@picomark/node';
import { alerts } from '@picomark/plugin-alerts';

const html = markdownToHtml(markdown, {
	plugins: [alerts()]
});
```

**Input**

```md
> [!NOTE]
> Read the *docs* first.
```

**Output**

```html
<div class="markdown-alert markdown-alert-note">
	<p class="markdown-alert-title">
		<svg
			class="octicon octicon-info mr-2"
			viewBox="0 0 16 16"
			version="1.1"
			width="16"
			height="16"
			aria-hidden="true"
		>
			<path d="..."></path>
		</svg>Note
	</p>
	<p>Read the <em>docs</em> first.</p>
</div>
```

The icons are GitHub's [Octicons](https://github.com/primer/octicons). For the styles, use GitHub's CSS, for example from [`github-markdown-css`](https://github.com/sindresorhus/github-markdown-css), or your own.

The rules are GitHub's:

- The marker is alone on the first line of the blockquote, in any case (`[!note]` works too).
- An alert needs content after the marker. `> [!NOTE]` alone stays a blockquote.
- Only blockquotes at the top level are alerts, not those in lists or other blockquotes.
- If a link definition such as `[!note]: /url` turns the marker into a link, it isn't an alert.

In `markdownToMdast` the alert is a `blockquote` with `data.hName` and `data.hProperties`, and `markdownToHast` renders it as a `div`. Leave the plugin out of `markdownToMarkdown`: it would write the title and the icon's HTML instead of the marker.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `titles` | `Note`, `Tip`, `Important`, `Warning`, `Caution` | Changes the titles shown in the alerts, for example to translate them. `{ note: 'Good to know' }` changes the title of `[!NOTE]` alerts, and the others keep their default. |

## Differences from GitHub

The HTML is the same as GitHub's, apart from whitespace between elements and GitHub's internal `data-component` attribute on the icons. Alerts inside HTML blocks such as `<details>` render too, while GitHub shows them as plain blockquotes.

The plugin supports only GitHub's syntax: no custom types (such as `[!DANGER]` or Obsidian callouts) and no titles on the marker line (`> [!NOTE] My title`). It also has no options for the element name, class names or icons. Change those with CSS, or with a small [plugin](https://github.com/filipsobol/picomark/blob/main/docs/writing-plugins.md) that runs after `alerts`.
