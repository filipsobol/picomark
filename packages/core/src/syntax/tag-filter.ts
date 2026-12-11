// The opening `<` of the raw HTML tags that GFM disallows. Browsers end a tag name at `/` too. At the end of a block, the
// line ending follows in the output.
const FILTERED_TAG = /<(?=\/?(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?:[\t-\r />]|$))/gi;

export function filterTags(html: string): string {
	return html.replace(FILTERED_TAG, '&lt;');
}
