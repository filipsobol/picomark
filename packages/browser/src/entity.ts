// Named character references, decoded by the browser's HTML parser instead of a table of all the names. In an
// attribute value, the parser leaves a name without its semicolon as written when a letter or digit follows (`&notit;`),
// so it decodes `&name;` exactly when the whole name is known, as CommonMark requires.
const decoded = new Map<string, string>();
let template: HTMLTemplateElement | undefined;
let policy: Policy | undefined;

type Policy = { createHTML: (name: string) => string };

declare const trustedTypes: { createPolicy: (name: string, policy: Policy) => Policy };

// Pages that enforce Trusted Types only accept HTML from a policy. This one takes a name, not HTML, and drops everything
// but ASCII letters and digits, so whatever it's called with, the result is an `i` element with a harmless title.
function createPolicy(): Policy {
	const rules: Policy = { createHTML: (name) => `<i title="&${name.replace(/[^\dA-Za-z]/g, '')};">` };

	try {
		return trustedTypes.createPolicy('picomark', rules);
	} catch {
		// No Trusted Types, or the page doesn't allow the policy. Then it may still allow strings.
		return rules;
	}
}

const HAS_DOM = typeof document !== 'undefined';

export function requireDom(): void {
	if (!HAS_DOM) {
		throw new Error(
			"picomark: @picomark/browser needs a DOM, which this runtime doesn't have. Use @picomark/node instead.",
		);
	}
}

// Core passes only ASCII letters and digits as the name.
export function decodeEntity(text: string, start: number, end: number): string | undefined {
	const name = text.slice(start, end);
	const known = decoded.get(name);

	if (known !== undefined) {
		return known;
	}

	requireDom();
	// Elements named `createElement` in the page hide the method on `document`.
	template ??= Document.prototype.createElement.call(document, 'template') as HTMLTemplateElement;
	policy ??= createPolicy();
	template.innerHTML = policy.createHTML(name);

	const value = (template.content.firstChild as Element).getAttribute('title')!;

	if (value === `&${name};`) {
		return undefined;
	}

	// Only known names are kept, so the cache can't grow past the 2,125 names, whatever the input.
	decoded.set(name, value);

	return value;
}
