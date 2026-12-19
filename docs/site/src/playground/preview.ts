import style from './preview.css?raw';

// The browser is slow to parse large, deeply nested HTML, and that can't be stopped. Small HTML can be slow to show too,
// such as SVG with many nested `<use>` elements, and nothing here prevents that.
const MAX_PREVIEW = 200_000;

// Browsers connect to servers in ways that the content security policy doesn't cover: for `<link rel="preconnect">`,
// before they block a `<frame>`, and when a link is pressed. `<meta>` can turn on DNS prefetching, and the `srcdoc` of an
// `<iframe>` can hold any of these. Renaming the tags in the text, wherever they are, can't be tricked the way that
// parsing and writing the HTML again can. What's left is `href` on MathML, which Firefox connects to when pressed.
export function disableConnections(html: string): string {
	return html.replace(/<(\/?)(link|meta|i?frame|(?:a|area)(?=[\s/>]))/gi, '<$1x-$2');
}

/** An iframe that shows the HTML in the `light` or `dark` theme without running its scripts, or `undefined` if it's too large. */
export function createPreview(html: string, theme: string): HTMLIFrameElement | undefined {
	if (html.length > MAX_PREVIEW) {
		return;
	}

	const frame = document.createElement('iframe');

	// Must come before `srcdoc`. Without any `allow-` flags, nothing in the frame can run or leave it.
	frame.setAttribute('sandbox', '');
	frame.title = 'Preview';
	frame.className = 'size-full bg-page';
	frame.srcdoc = `<!doctype html><html style="color-scheme: ${theme === 'dark' ? 'dark' : 'light'}"><style>${style}</style>${disableConnections(html)}`;

	return frame;
}
