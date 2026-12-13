import { escapeHtml } from '../syntax/shared.ts';
import { describe } from './describe.ts';

export type AttributeValue = string | number | boolean | readonly (string | number)[];

// hast property names whose HTML attribute name doesn't follow from the `data*` and `aria*` rules, like property-information.
const ATTRIBUTE_NAMES = /* @__PURE__ */ new Map([
	['className', 'class'],
	['htmlFor', 'for'],
	['httpEquiv', 'http-equiv'],
	['acceptCharset', 'accept-charset'],
]);

const PROPERTY_NAMES = /* @__PURE__ */ new Map(
	[...ATTRIBUTE_NAMES].map(([property, attribute]) => [attribute, property]),
);

// The hast property name of an HTML attribute name. Like remark-rehype with `hProperties`, other names are kept as given.
export function propertyName(name: string): string {
	return PROPERTY_NAMES.get(name) ?? name;
}

// Tag and attribute names render as given, so they can't hold whitespace, quotes, `<`, `>`, `/`, `=` or NUL.
const HTML_NAME = /^[^\s"'<>/=\0]+$/;
// Attributes whose array values hast-util-to-html joins with commas.
const COMMA_SEPARATED = /* @__PURE__ */ new Set(['accept', 'coords', 'exportparts']);

export function checkTagName(name: unknown): asserts name is string {
	if (typeof name !== 'string' || !HTML_NAME.test(name)) {
		throw new TypeError('picomark: `data.hName` must be an HTML tag name, got ' + describe(name));
	}
}

// HTML attribute names are case-insensitive, so they are stored in lowercase.
export function attributeName(name: string): string {
	// Most names are in their HTML form already, and this runs for every attribute that plugins set.
	if (typeof name === 'string' && /^[a-z][a-z\d-]*$/.test(name)) {
		return name;
	}

	if (typeof name !== 'string' || !HTML_NAME.test(name)) {
		throw new TypeError('picomark: attribute names must be valid HTML attribute names, got ' + describe(name));
	}

	const html = ATTRIBUTE_NAMES.get(name) ?? derivedAttributeName(name);

	// `__proto__` can't be an own property of the plain objects in mdast and hast, so it is rejected in any spelling.
	if (html === '__proto__') {
		throw new TypeError('picomark: attribute names must be valid HTML attribute names, got ' + describe(name));
	}

	return html;
}

function derivedAttributeName(name: string): string {
	if (/^data[A-Z]/.test(name)) {
		return name.replace(/[A-Z]/g, (upper) => '-' + upper.toLowerCase());
	}

	if (/^aria[A-Z]/.test(name)) {
		return 'aria-' + name.slice(4).toLowerCase();
	}

	return name.replace(/^(xlink|xmlns|xml)(?=[A-Z])/, '$1:').toLowerCase();
}

// `null`, `undefined` and `false` remove an attribute, including one picomark renders itself, like hast properties do.
export function attributeValue(name: string, value: unknown): AttributeValue {
	if (value === null || value === undefined) {
		return false;
	}

	if (Array.isArray(value)) {
		// Throws for items that can't be strings, such as symbols, which `String(item)` would accept.
		value.join();

		return [...value];
	}

	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		return value;
	}

	throw new TypeError(
		`picomark: attribute ${describe(name)} must be a string, number, boolean, array or null, got ${describe(value)}`,
	);
}

export function attributeHtml(name: string, value: AttributeValue): string {
	if (value === false) {
		return '';
	}

	if (value === true) {
		return ' ' + name;
	}

	const text = Array.isArray(value) ? value.join(COMMA_SEPARATED.has(name) ? ', ' : ' ') : String(value);

	return ' ' + name + '="' + escapeHtml(text) + '"';
}
