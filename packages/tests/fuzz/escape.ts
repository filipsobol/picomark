// The HTML oracle of the `escape` fuzzer: parsed by a browser's rules (parse5), the HTML that markdownToHtml writes may
// only hold elements and attributes from picomark's own output, or with `allowDangerousHtml`, elements that the input's
// raw HTML has. The URLs, titles and language classes it writes must be the ones in the tree, so nothing breaks out of
// an attribute.

import { parseFragment } from 'parse5';
import { normalizeUri } from '../../core/src/syntax/link.ts';
import { filterTags } from '../../core/src/syntax/tag-filter.ts';
import { resolver, walk } from './walk.ts';
import type { MdastNode } from '@picomark/node';
import type { DefaultTreeAdapterTypes } from 'parse5';

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.ChildNode | DefaultTreeAdapterTypes.DocumentFragment;

// The elements picomark writes, with the attributes each may have.
const FOOTNOTE_LINK = ['href', 'id', 'data-footnote-ref', 'aria-describedby', 'data-footnote-backref', 'aria-label'];
const VOCABULARY: Record<string, string[]> = {
	a: ['href', 'title', 'class', ...FOOTNOTE_LINK],
	blockquote: [],
	br: [],
	code: ['class'],
	del: [],
	em: [],
	h2: ['id', 'class'],
	hr: [],
	img: ['src', 'alt', 'title'],
	input: ['type', 'checked', 'disabled'],
	li: ['id', 'class'],
	ol: ['start', 'class'],
	p: [],
	pre: [],
	section: ['data-footnotes', 'class'],
	strong: [],
	sup: [],
	table: [],
	tbody: [],
	td: ['align'],
	th: ['align'],
	thead: [],
	tr: [],
	ul: ['class'],
};

for (const tag of ['h1', 'h3', 'h4', 'h5', 'h6']) {
	VOCABULARY[tag] = [];
}

const CLASSES = new Set(['contains-task-list', 'task-list-item', 'footnotes', 'sr-only', 'data-footnote-backref']);

/** Returns what's wrong with `html`, the markdownToHtml output for the Markdown whose tree is `tree`, or undefined. */
export function checkEscaping(html: string, tree: MdastNode, dangerous: boolean): string | undefined {
	// Raw HTML may use any element, and may have links and images of its own or hide picomark's in a comment or script.
	const raw = new Set<string>();
	let hasRaw = false;

	for (const node of walk(tree)) {
		if (!dangerous || node.type !== 'html') {
			continue;
		}

		hasRaw = true;

		const value = String(node.value).toLowerCase();

		// The tag filter may turn a `<` in a name into `&lt;`, so names come from the filtered value too.
		for (const text of [value, filterTags(value)]) {
			for (const match of text.matchAll(/<\/?([a-z][^\t\n\f\r />]*)/g)) {
				raw.add(match[1]);
			}
		}
	}

	const problems: string[] = [];
	const found = { links: [] as string[], images: [] as string[], classes: [] as string[] };
	const ids = new Set<string>();
	const footnoteHrefs: string[] = [];

	const visit = (node: Node, inFootnotes: boolean) => {
		let footnotes = inFootnotes;

		if ('tagName' in node) {
			const element = node as Element;
			const tag = element.tagName;
			const allowed = VOCABULARY[tag];
			const attribute = (name: string) => element.attrs.find((a) => a.name === name)?.value;

			if (!raw.has(tag)) {
				if (!allowed) {
					problems.push('element ' + tag);
				}

				for (const { name, value } of element.attrs) {
					if (!allowed?.includes(name)) {
						problems.push(`attribute ${tag} ${name}`);
					} else if (name === 'type' && value !== 'checkbox') {
						problems.push(`input type ${value}`);
					} else if (name === 'class' && tag !== 'code' && !CLASSES.has(value)) {
						problems.push(`class ${value}`);
					}
				}
			}

			if (tag === 'section' && attribute('data-footnotes') !== undefined) {
				footnotes = true;
			}

			const title = '\n' + (attribute('title') ?? '');
			const id = attribute('id');

			if (id !== undefined) {
				ids.add(id);
			}

			const footnote =
				attribute('data-footnote-ref') !== undefined || attribute('data-footnote-backref') !== undefined;

			// Only calls: a back reference from a footnote called in an image description dangles, as on GitHub (see
			// edge.test.ts).
			if (attribute('data-footnote-ref') !== undefined) {
				footnoteHrefs.push(attribute('href') ?? '');
			}

			if (!footnotes && !footnote && tag === 'a') {
				found.links.push(attribute('href') + title);
			}

			if (!footnotes && tag === 'img') {
				found.images.push(attribute('src') + title + '\n' + withoutWhitespace(attribute('alt')));
			}

			if (!footnotes && tag === 'code' && attribute('class') !== undefined) {
				found.classes.push(attribute('class')!);
			}
		}

		if ('childNodes' in node) {
			for (const child of node.childNodes) {
				visit(child, footnotes);
			}
		}
	};

	visit(parseFragment(html), false);

	if (!hasRaw) {
		// Footnote calls point at ids in the same document.
		for (const href of footnoteHrefs) {
			if (!href.startsWith('#') || !ids.has(href.slice(1))) {
				problems.push('footnote href ' + href);
			}
		}

		// markdownToHtml writes only referenced footnotes, after the content, so links in footnotes aren't compared.
		const want = expected(walk(tree, true), resolver(walk(tree)));

		for (const kind of ['links', 'images', 'classes'] as const) {
			const list = found[kind].sort();

			if (list.length !== want[kind].length || list.some((value, i) => value !== want[kind][i])) {
				problems.push(kind + ' ' + JSON.stringify(list));
			}
		}
	}

	return problems.length ? problems.join(', ') : undefined;
}

// Browsers skip control characters and spaces before a URL, and tabs and line endings in it. picomark encodes them.
const isUnsafe = (url: string) => /^(?:javascript|vbscript|file|data(?!:image\/(?:gif|png|jpeg|webp)[;,])):/i.test(url);

// What links, images and code blocks should write, outside footnotes, as sorted lists. `resolve` also finds definitions in
// footnotes.
function expected(nodes: MdastNode[], resolve: ReturnType<typeof resolver>) {
	const want = { links: [] as string[], images: [] as string[], classes: [] as string[] };

	for (const node of nodes) {
		const reference = node.type === 'linkReference' || node.type === 'imageReference';
		const target = reference ? resolve(node) : node;

		if (!target || isUnsafe(String(target.url ?? ''))) {
			continue;
		}

		const pair = normalizeUri(String(target.url ?? '')) + '\n' + (target.title ?? '');

		if (node.type === 'link' || node.type === 'linkReference') {
			want.links.push(pair);
		} else if (node.type === 'image' || node.type === 'imageReference') {
			want.images.push(pair + '\n' + withoutWhitespace(node.alt));
		} else if (node.type === 'code' && node.lang) {
			want.classes.push('language-' + String(node.lang).split(/\s+/)[0]);
		} else if (node.type === 'inlineMath' || node.type === 'math') {
			want.classes.push(`language-math math-${node.type === 'math' ? 'display' : 'inline'}`);
		}
	}

	return { links: want.links.sort(), images: want.images.sort(), classes: want.classes.sort() };
}

// Alt text compared without whitespace: markdownToHtml writes line endings and hard breaks in it as spaces
// (docs/compatibility.md, image descriptions), and NUL as U+FFFD. Without `allowDangerousHtml`, it leaves out comments.
// One that never closes ends with its raw HTML node. The next `>` is close enough, as in `<!X<!--a>`.
const withoutWhitespace = (value: unknown) =>
	String(value ?? '')
		.replaceAll('\0', '\uFFFD')
		.replace(/<!--(?:-?>|[^]*?-->|[^>]*>?)/g, '')
		.replace(/\s+/g, '');

// What the first-party plugins add to picomark's own elements.
const PLUGIN_VOCABULARY: Record<string, string[]> = {
	a: ['aria-hidden', 'tabindex', 'rel', 'target'],
	div: ['class', 'title'],
	h1: ['id'],
	h2: ['id'],
	h3: ['id'],
	h4: ['id'],
	h5: ['id'],
	h6: ['id'],
	p: ['class'],
	path: ['d'],
	span: ['class'],
	svg: ['class', 'viewBox', 'version', 'width', 'height', 'aria-hidden'],
};

/**
 * Returns what's unsafe in `html`, the output of the default options with any first-party plugins, or undefined. The URLs
 * are parsed as browsers do rather than with picomark's own rule, which would miss the same URLs.
 */
export function checkSafe(html: string): string | undefined {
	const problems: string[] = [];

	const visit = (node: Node) => {
		if (node.nodeName === '#comment') {
			problems.push('comment');
		}

		if ('tagName' in node) {
			const allowed = [VOCABULARY, PLUGIN_VOCABULARY].flatMap((vocabulary) => vocabulary[node.tagName] ?? []);

			if (!VOCABULARY[node.tagName] && !PLUGIN_VOCABULARY[node.tagName]) {
				problems.push('element ' + node.tagName);
			}

			for (const { name, value } of node.attrs) {
				if (!allowed.includes(name)) {
					problems.push(`attribute ${node.tagName} ${name}`);
				} else if ((name === 'href' || name === 'src') && runsOrReadsFiles(value)) {
					problems.push('url ' + value);
				}
			}
		}

		if ('childNodes' in node) {
			node.childNodes.forEach(visit);
		}
	};

	visit(parseFragment(html));

	return problems.length ? problems.join(', ') : undefined;
}

function runsOrReadsFiles(value: string): boolean {
	const url = URL.parse(value, 'https://example.com');

	return (
		url !== null &&
		(['javascript:', 'vbscript:', 'file:'].includes(url.protocol) ||
			(url.protocol === 'data:' && !/^image\/(?:gif|png|jpeg|webp)[;,]/i.test(url.pathname)))
	);
}
