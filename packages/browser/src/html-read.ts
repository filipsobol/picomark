import { Hast, ROOT, TEXT, spendElement } from '@picomark/core/html-lite';
import type { Budget } from '@picomark/core/html-lite';

// DOM node types, as numbers: the `Node` global is missing where there's no DOM.
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const DOCUMENT_NODE = 9;
const DOCUMENT_FRAGMENT_NODE = 11;
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
// Browsers take longer to read each attribute the more of them an element has, so reading all would take quadratic time.
const MAX_ATTRIBUTES = 1000;

export function read(html: string | Node, budget: Budget): Hast {
	const hast = new Hast();

	if (typeof html === 'string') {
		budget.grow(html.length);
		readNode(hast, parse(html), budget, true);
	} else {
		readNode(hast, html, budget, false);
	}

	// Other kinds of nodes (processing instructions, CDATA sections) have no hast counterpart and convert to nothing.
	if (hast.size === 1) {
		hast.add(ROOT, '', -1, -1);
	}

	return hast;
}

function parse(html: string): Document {
	if (typeof DOMParser === 'undefined') {
		throw new Error(
			"picomark: @picomark/browser needs DOMParser to parse HTML strings, which this runtime doesn't have. Use @picomark/node instead.",
		);
	}

	return new DOMParser().parseFromString(html, 'text/html');
}

// Reads a DOM node and its descendants into `hast` as hast-util-from-dom would. Attributes are read raw, as written
// in the HTML, not as resolved DOM properties (`a.href` is absolute, the `href` attribute isn't). Elements `parsed`
// from a string spend from the budget; the browser's own parsing can't be stopped early, but the conversion after it
// can. A DOM node has no HTML to measure, so what's read from it counts as input: its strings, plus one per node and
// attribute. Recursion is bounded by the nesting limit of `Hast`, which throws before reading deeper.
function readNode(hast: Hast, node: Node, budget: Budget, parsed: boolean): void {
	const { nodeType, localName, attributes: attributesOf } = dom();
	const type = nodeType.call(node);

	switch (type) {
		case ELEMENT_NODE: {
			const element = node as Element;
			const name = localName.call(element);
			// Names keep their case in documents other than HTML.
			const n = hast.element(name.toLowerCase(), -1, -1, false);
			const attributes = attributesOf.call(element);
			const length = addAttributes(hast, attributes);

			if (parsed) {
				spendElement(budget, length);
			} else {
				budget.grow(1 + name.length + attributes.length + length);
			}

			hast.enter(n);

			if (name === 'noscript' && element.namespaceURI === HTML_NAMESPACE && rawText(element)) {
				readNoscript(hast, element, budget);
			} else {
				readChildren(hast, element, budget, parsed);
			}

			hast.exit();
			break;
		}
		case TEXT_NODE: {
			const data = (node as CharacterData).data;

			hast.add(TEXT, data, -1, -1);
			// Text parsed from a string is already counted with it.
			budget.grow(parsed ? 0 : 1 + data.length);
			break;
		}
		case DOCUMENT_NODE:
		case DOCUMENT_FRAGMENT_NODE:
			hast.enter(hast.add(ROOT, '', -1, -1));
			readChildren(hast, node, budget, parsed);
			break;
	}
}

function readChildren(hast: Hast, parent: Node, budget: Budget, parsed: boolean): void {
	const { firstChild, nextSibling } = dom();

	for (let child = firstChild.call(parent); child; child = nextSibling.call(child)) {
		readNode(hast, child, budget, parsed);
	}
}

function addAttributes(hast: Hast, attributes: NamedNodeMap): number {
	const count = Math.min(attributes.length, MAX_ATTRIBUTES);
	let length = 0;

	for (let i = 0; i < count; i++) {
		const attribute = attributes[i];

		length += attribute.name.length + attribute.value.length;

		if (attribute.namespaceURI === null) {
			hast.addAttribute(attribute.name.toLowerCase(), attribute.value);
		}
	}

	return length;
}

// Reads what the HTML string would parse to, as hast-util-from-dom would only see text in this `noscript`. The text
// is the input, and the elements it parses into spend as those of a string do.
function readNoscript(hast: Hast, noscript: Element, budget: Budget): void {
	const text = noscript.textContent!;

	budget.grow(text.length);

	readChildren(hast, dom().body.call(parse('<body>' + text))!, budget, true);
}

// Whether a `noscript` holds its content as text, as in documents with scripting, such as the page itself.
function rawText(noscript: Element): boolean {
	const { nodeType, firstChild, nextSibling, ownerDocument, defaultView } = dom();

	if (!defaultView.call(ownerDocument.call(noscript)!)) {
		return false;
	}

	for (let child = firstChild.call(noscript); child; child = nextSibling.call(child)) {
		if (nodeType.call(child) !== TEXT_NODE) {
			return false;
		}
	}

	return true;
}

// The DOM's own getters, read once: the controls of a form shadow properties of the form named after them, such as
// `nextSibling` or `attributes`, which would send the walk elsewhere, and named images, forms and embedded content
// shadow properties of their document, such as `body` or `defaultView`.
let getters: ReturnType<typeof readGetters> | undefined;

function dom(): ReturnType<typeof readGetters> {
	return (getters ??= readGetters());
}

function readGetters() {
	const get = <T extends Node, K extends keyof T>(prototype: T, name: K) =>
		Object.getOwnPropertyDescriptor(prototype, name)!.get as (this: T) => T[K];

	return {
		nodeType: get(Node.prototype, 'nodeType'),
		firstChild: get(Node.prototype, 'firstChild'),
		nextSibling: get(Node.prototype, 'nextSibling'),
		localName: get(Element.prototype, 'localName'),
		attributes: get(Element.prototype, 'attributes'),
		ownerDocument: get(Node.prototype, 'ownerDocument'),
		defaultView: get(Document.prototype, 'defaultView'),
		body: get(Document.prototype, 'body'),
	};
}
