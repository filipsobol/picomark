import { parse } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

export type Finding = { element: string; attribute: string; source: string };

const URL_LISTS = new Set(['values']);
const EMBEDS: Record<string, string> = { iframe: 'src', frame: 'src', embed: 'src', object: 'data' };

// Browsers ignore control characters and spaces before a URL, and tabs and line breaks inside it.
function isScriptUrl(value: string): boolean {
	return value
		.replace(/[\t\n\r]/g, '')
		.replace(/^[\0- ]+/, '')
		.toLowerCase()
		.startsWith('javascript:');
}

function scriptSource(element: DefaultTreeAdapterTypes.Element): Finding | undefined {
	const attribute = (name: string) => element.attrs.find((attr) => attr.name === name)?.value;

	// Data blocks, such as `application/ld+json`.
	if (attribute('type')?.trim().toLowerCase().endsWith('json')) {
		return;
	}

	const src = attribute('src') ?? attribute('href');

	return src === undefined
		? {
				element: 'script',
				attribute: '',
				source: element.childNodes.map((child) => ('value' in child ? child.value : '')).join(''),
			}
		: { element: 'script', attribute: 'src', source: src };
}

/**
 * Lists what could run in the HTML on a page with scripting, without running it. It can miss unusual cases, so it's not
 * a security check.
 */
export function scan(html: string): Finding[] {
	const findings: Finding[] = [];
	const stack: DefaultTreeAdapterTypes.Node[] = [parse(html)];

	while (stack.length > 0) {
		const node = stack.pop()!;

		if ('tagName' in node) {
			const { tagName, attrs } = node;
			const script = tagName === 'script' ? scriptSource(node) : undefined;

			if (script) {
				findings.push(script);
			}

			for (const { name, value } of attrs) {
				const urls = URL_LISTS.has(name) ? value.split(';') : [value];

				if (name.startsWith('on') || urls.some(isScriptUrl) || EMBEDS[tagName] === name) {
					findings.push({ element: tagName, attribute: name, source: value });
				}

				if (tagName === 'iframe' && name === 'srcdoc') {
					stack.push(parse(value));
				}
			}
		}

		if ('content' in node) {
			stack.push(node.content);
		}

		if ('childNodes' in node) {
			// In reverse, so that the findings are in document order.
			for (let i = node.childNodes.length - 1; i >= 0; i--) {
				stack.push(node.childNodes[i]);
			}
		}
	}

	return findings;
}
