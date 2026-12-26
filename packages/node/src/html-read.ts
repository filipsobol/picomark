import { defaultTreeAdapter, parse } from 'parse5';
import { Hast, ROOT, TEXT, spendElement } from '@picomark/core/html-lite';
import type { Budget } from '@picomark/core/html-lite';
import type { DefaultTreeAdapterTypes } from 'parse5';

// Parses like rehype-parse (hast-util-from-html) and reads parse5's tree as hast-util-from-parse5 does.
export function read(html: string, locations: boolean, budget: Budget): Hast {
	const treeAdapter: typeof defaultTreeAdapter = {
		...defaultTreeAdapter,
		onElementCreated(element) {
			let size = 0;

			for (const attribute of element.attrs) {
				size += attribute.name.length + attribute.value.length;
			}

			spendElement(budget, size);
		},
	};
	const document = parse(html, { sourceCodeLocationInfo: locations, scriptingEnabled: false, treeAdapter });
	const hast = new Hast();

	hast.enter(hast.add(ROOT, '', -1, -1));
	readChildren(hast, document.childNodes);

	return hast;
}

// Recursion is bounded by the nesting limit of `Hast`, which throws before reading deeper.
function readChildren(hast: Hast, nodes: DefaultTreeAdapterTypes.ChildNode[]): void {
	for (const node of nodes) {
		const location = node.sourceCodeLocation;
		const start = location ? location.startOffset : -1;
		const end = location ? location.endOffset : -1;

		switch (node.nodeName) {
			case '#text':
				hast.add(TEXT, (node as DefaultTreeAdapterTypes.TextNode).value, start, end);
				break;
			case '#comment':
			case '#documentType':
				break;
			default: {
				const element = node as DefaultTreeAdapterTypes.Element;
				const n = hast.element(element.tagName, start, end, Boolean(element.sourceCodeLocation?.endTag));

				addAttributes(hast, element.attrs);

				hast.enter(n);
				readChildren(hast, element.childNodes);
				hast.exit();
			}
		}
	}
}

function addAttributes(hast: Hast, attributes: DefaultTreeAdapterTypes.Element['attrs']): void {
	for (const attribute of attributes) {
		if (!attribute.namespace) {
			hast.addAttribute(attribute.name, attribute.value);
		}
	}
}
