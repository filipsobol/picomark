import {
	DIRECTIVE,
	LABEL,
	PARAGRAPH,
	TAB_WIDTH,
	attributeHtml,
	attributeName,
	attributeValue,
	checkTagName,
	describe,
	encodeLeadingSpace,
	propertyName,
	skipRun,
	unescapeMarkdown,
} from '@picomark/core/internal';
import type { AttributeValue, DirectiveSyntax, Syntax } from '@picomark/core/internal';

/** The name and attributes of a directive. */
export type Directive = { name: string; attributes: Record<string, string> };

/** The element that a directive renders as. */
export type DirectiveElement = {
	hName: string;
	/**
	 * Attributes, by their hast property or HTML name. Values are escaped, and invalid names throw, but `onclick` or
	 * `href` aren't checked.
	 */
	hProperties?: Record<string, unknown>;
};

/** Options of `directives`. */
export type DirectivesOptions = {
	/**
	 * The element that a directive renders as, or `undefined` for the default, a `div`. Attributes come from the document,
	 * so pass on only those you know to be safe.
	 */
	html?: (directive: Directive) => DirectiveElement | undefined;
};

type Head = Directive & {
	// Where the content of the label starts and ends, if there's one.
	label: [from: number, to: number] | undefined;
};

// Each line checks every directive around it.
const MAX_DEPTH = 100;
const MIN_COLONS = 3;
const NAME = /[^\s\0\p{P}\p{S}][[^\s\0\p{P}\p{S}]\-_]*/vy;
const ATTRIBUTE_NAME = /^[[^\s\0\p{P}\p{S}]\-_][[^\s\0\p{P}\p{S}]\-.:_]*$/v;
// `#id` or `.class`, or a name with a value or without.
const ATTRIBUTE =
	/[ \t]*(?:([#.])([^\s"#'.<=>`\}]+)(?=[#.\}\s])|([[^\s\0\p{P}\p{S}]\-_][[^\s\0\p{P}\p{S}]\-.:_]*)(?:[ \t]*=[ \t]*(?:"([^"]*)"|'([^']*)'|([^\s"'<=>`\}]+))(?=[\}\s]))?)/vy;
// `m` also matches at U+2028 and U+2029, which can only make a fence longer than it needs to be.
const COLON_LINE = /^([ \t]*)(:{3,})[ \t]*$/gm;
const ATTRIBUTES_END = /[ \t]*\}/y;
const BRACKET = /\\[[\]\\]|[[\]]/g;

/**
 * Adds container directives: blocks between `:::name[label]{attributes}` and `:::`.
 *
 * ```ts
 * const syntax = [directives({ html: ({ name }) => (name === 'note' ? { hName: 'aside' } : undefined) })];
 *
 * markdownToHtml(':::note\nHello\n:::', { syntax });
 * // '<aside>\n<p>Hello</p>\n</aside>\n'
 * ```
 */
export function directives({ html }: DirectivesOptions = {}): Syntax {
	// The attributes by their HTML name: of two spellings of one, such as `className` and `class`, the last one counts.
	const element = (value: string): { hName: string; attributes: Map<string, AttributeValue> } => {
		const { name, attributes } = parse(value, unescapeMarkdown)!;
		const { hName, hProperties = {} } = html?.({ name, attributes }) ?? { hName: 'div' };

		checkTagName(hName);

		return {
			hName,
			attributes: new Map(
				Object.entries(hProperties).map(([key, property]) => [
					attributeName(key),
					attributeValue(key, property),
				]),
			),
		};
	};

	const directive: DirectiveSyntax = {
		start,
		addColonLines(lines, content, column) {
			for (const [, indent, colons] of content.matchAll(COLON_LINE)) {
				const at = [...indent].reduce(
					(to, space) => to + (space === '\t' ? TAB_WIDTH - (to % TAB_WIDTH) : 1),
					column,
				);

				lines.push([at, colons.length]);
			}
		},
		fence(lines, column) {
			// Further in, a line of colons is indented code.
			const sizes = lines.filter(([at]) => at - column < TAB_WIDTH).map(([, size]) => size + 1);

			return ':'.repeat(sizes.reduce((longest, size) => Math.max(longest, size), MIN_COLONS));
		},
		fields(value) {
			const { name, attributes } = parse(value, unescapeMarkdown)!;

			return { name, attributes };
		},
		value: ({ name, attributes }) => write(name, attributes),
		// The label goes between the name and the attributes.
		markdown: (value, label) =>
			label === null
				? value
				: value.replace(/^[^{]+/, (name) => `${name}[${encodeLeadingSpace(balance(label))}]`),
		html(value) {
			const { hName, attributes } = element(value);
			// With a value, as `html` needs it.
			const written = Array.from(attributes, ([key, known]) => attributeHtml(key, known === true ? '' : known));

			return [hName, written.join(''), '>\n', `</${hName}>\n`];
		},
		data(value) {
			const { hName, attributes } = element(value);

			return {
				hName,
				hProperties: Object.fromEntries(Array.from(attributes, ([key, known]) => [propertyName(key), known])),
			};
		},
	};

	return { [DIRECTIVE]: directive };
}

const start: DirectiveSyntax['start'] = (blocks, parentDepth, unescape) => {
	const { data, source, first, end } = blocks;
	const from = skipRun(source, first);
	const line = source.slice(from, end);
	const head = from - first < MIN_COLONS || blocks.directives.length >= MAX_DEPTH ? undefined : parse(line, unescape);

	if (head === undefined) {
		return false;
	}

	blocks.close(parentDepth);

	const { name, attributes, label } = head;
	const block = blocks.push(DIRECTIVE, first);

	data.setFence(block, source.charCodeAt(first), from - first, blocks.firstCol - blocks.col, write(name, attributes));
	blocks.directives.push(blocks.stack.length - 1);
	// TODO(0.6.0): remove. Only `@picomark/core` 0.5.0 needs this call.
	blocks.clearBlank();

	if (label !== undefined) {
		const text = from + label[0];
		const stop = from + label[1];
		const paragraph = data.add(PARAGRAPH, text - 1, block);

		data.extendText(paragraph, text, stop);
		// TODO(0.6.0): pass only the array. `@picomark/core` 0.5.0 needs the object.
		data.setAnchors(paragraph, { anchors: [0, text] });
		data.setStop(paragraph, stop + 1);
		data.setFlag(paragraph, LABEL);
		data.close(paragraph);
	}

	return true;
};

// Parses what follows the colons on the first line of a directive, if it's one. Only a document can have named character
// references, which need the parser's `unescapeMarkdown`: this package can have its own copy of core, without a decoder.
function parse(line: string, unescape: (text: string) => string): Head | undefined {
	NAME.lastIndex = 0;

	const name = NAME.exec(line)?.[0];

	if (name === undefined || /[-_]$/.test(name)) {
		return undefined;
	}

	const close = line[name.length] === '[' ? brackets(line.slice(name.length)).close : -1;
	const label: Head['label'] = close === -1 ? undefined : [name.length + 1, name.length + close];
	const rest = label === undefined ? name.length : label[1] + 1;
	const attributes: Record<string, string> = {};
	let end = rest;

	if (line[end] === '{') {
		let at = end + 1;

		ATTRIBUTE.lastIndex = at;

		for (let match = ATTRIBUTE.exec(line); match !== null; match = ATTRIBUTE.exec(line)) {
			const [, marker, shortcut, named, double, single, plain] = match;
			const key = named ?? (marker === '#' ? 'id' : 'class');
			// Only character references: a backslash stays.
			const value = unescape((shortcut ?? double ?? single ?? plain ?? '').replaceAll('\\', '\\\\'));

			// A plain object can't hold `__proto__`, and as an HTML attribute it throws in any case.
			if (key.toLowerCase() !== '__proto__') {
				attributes[key] = key === 'class' && attributes.class ? attributes.class + ' ' + value : value;
			}

			at = ATTRIBUTE.lastIndex;
		}

		ATTRIBUTES_END.lastIndex = at;
		end = ATTRIBUTES_END.test(line) ? ATTRIBUTES_END.lastIndex : end;
	}

	return /[^ \t]/.test(line.slice(end)) ? undefined : { name, attributes, label };
}

// Where the bracket that `text` starts with closes, or -1, and how many brackets in it close or open none.
function brackets(text: string): { close: number; unopened: number; unclosed: number } {
	let close = -1;
	let unopened = 0;
	let unclosed = 0;

	for (const { 0: bracket, index } of text.matchAll(BRACKET)) {
		if (bracket === '[') {
			unclosed++;
		} else if (bracket === ']' && unclosed === 0) {
			unopened++;
		} else if (bracket === ']' && --unclosed === 0 && close === -1) {
			close = index;
		}
	}

	return { close, unopened, unclosed };
}

function write(name: unknown, attributes: unknown): string {
	if (typeof name !== 'string' || parse(name, unescapeMarkdown)?.name !== name) {
		throw new TypeError(
			`picomark: \`name\` of a containerDirective node must be letters, digits, "-" and "_", got ${describe(name)}`,
		);
	}

	if (typeof (attributes ?? {}) !== 'object' || Array.isArray(attributes)) {
		throw new TypeError(
			`picomark: \`attributes\` of a containerDirective node must be an object, got ${describe(attributes)}`,
		);
	}

	const pairs = Object.entries(attributes ?? {})
		.filter(([, value]) => value !== null && value !== undefined)
		.map(([key, value]) => writeAttribute(key, String(value)));

	return pairs.length === 0 ? name : `${name}{${pairs.join(' ')}}`;
}

function writeAttribute(name: string, value: string): string {
	if (!ATTRIBUTE_NAME.test(name)) {
		throw new TypeError(`picomark: directives can't have an attribute named ${describe(name)}`);
	}

	const escaped = value.replaceAll(/["<\0\r\n]|&(?=[#\da-z])/gi, (character) => `&#${character.charCodeAt(0)};`);

	return value ? `${name}="${escaped}"` : name;
}

// Brackets in text have backslashes, but those in code, HTML and URLs can't, and would end the label or keep it open.
// Comments with the missing ones pair them.
function balance(label: string): string {
	const { unopened, unclosed } = brackets(label);

	return (
		(unopened ? `<!--${'['.repeat(unopened)}-->` : '') + label + (unclosed ? `<!--${']'.repeat(unclosed)}-->` : '')
	);
}
