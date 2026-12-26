import { checkTagName } from '../common/attributes.ts';
import {
	TYPES,
	ROOT,
	LIST,
	ITEM,
	HEADING,
	CODE,
	HTML,
	FOOTNOTE,
	DEFINITION,
	TEXT,
	INLINE_CODE,
	INLINE_MATH,
	MATH,
	DIRECTIVE,
	LINK,
	IMAGE,
	IMAGE_REF,
	YAML,
	TOML,
	ORDERED,
	UNCHECKED,
	CHECKED,
	codeFlags,
} from './arena.ts';
import { checkDepth, checkField, setStart, checkedFlag, setAlt } from './mdast-insert.ts';
import { VIEW_TYPES, article, viewKind } from './mdast.ts';
import type { Tree } from './arena.ts';
import type { SettableFields } from './plugin.ts';

// Nodes that render as no element of their own.
export const NO_ELEMENT: ReadonlySet<number> = new Set([ROOT, TEXT, HTML, DEFINITION, FOOTNOTE, YAML, TOML]);

const SETTABLE = /* @__PURE__ */ new Map<string, readonly number[]>(
	/* @__PURE__ */ Object.entries({
		value: [TEXT, INLINE_CODE, HTML, CODE, INLINE_MATH, MATH, YAML, TOML],
		url: [LINK, IMAGE, DEFINITION],
		title: [LINK, IMAGE, DEFINITION],
		lang: [CODE],
		meta: [CODE, MATH],
		alt: [IMAGE, IMAGE_REF],
		name: [DIRECTIVE],
		attributes: [DIRECTIVE],
		depth: [HEADING],
		checked: [ITEM],
		start: [LIST],
		hName: /* @__PURE__ */ TYPES.map((_, kind) => kind).filter((kind) => !NO_ELEMENT.has(kind)),
	} satisfies Record<keyof SettableFields, readonly number[]>),
);

export function setField(tree: Tree, n: number, field: keyof SettableFields, value: unknown): void {
	const kind = viewKind(tree, n);
	const type = VIEW_TYPES[kind];

	if (!SETTABLE.get(field)?.includes(kind)) {
		const settable = [...SETTABLE.keys()].filter((name) => SETTABLE.get(name)!.includes(kind));
		const only = settable.length ? `, only ${settable.map((name) => `\`${name}\``).join(', ')}` : '';

		throw new TypeError(
			`picomark: \`${field}\` can't be set on ${article(type)} node${only}. ` +
				(type === 'raw' ? 'Use `ctx.replace` with a new `raw` node.' : 'Replace the node for other changes.'),
		);
	}

	const flags = tree.flags(n);

	switch (field) {
		case 'value':
		case 'url':
			checkField(typeof value === 'string', type, field, value, 'a string');
			tree.setValue(n, value);

			if (type === 'code') {
				tree.setFlags(n, codeFlags(value));
			}

			break;
		case 'title':
		case 'lang':
		case 'meta':
			checkField(value === null || typeof value === 'string', type, field, value, 'a string or null');
			(field === 'meta' ? tree.labels : tree.extras)[n] = value;
			break;
		case 'alt':
			checkField(typeof value === 'string', type, field, value, 'a string');
			setAlt(tree, n, value);
			break;
		case 'name':
		case 'attributes': {
			const syntax = tree.syntax![DIRECTIVE]!;

			tree.setValue(n, syntax.value({ ...syntax.fields(tree.value(n)), [field]: value }));
			break;
		}
		case 'depth':
			tree.setFlags(n, checkDepth(value));
			break;
		case 'checked':
			checkField(value === null || typeof value === 'boolean', type, field, value, 'a boolean or null');
			tree.setFlags(n, (flags & ~(CHECKED | UNCHECKED)) | checkedFlag(value));
			break;
		case 'start':
			if (!(flags & ORDERED)) {
				throw new TypeError('picomark: only ordered lists have a `start`');
			}

			setStart(tree, n, value);
			break;
		case 'hName':
			checkTagName(value);
			(tree.hNames ??= new Map()).set(n, value);
			break;
		default:
			field satisfies never;
	}
}
