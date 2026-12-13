import { describe } from '../common/describe.ts';

/**
 * Formatting options of `markdownToMarkdown` and `htmlToMarkdown`, with the same names and defaults as in
 * remark-stringify and remark-gfm. A value that isn't allowed throws.
 */
export type MarkdownStyle = {
	/** Marker of bullet lists: `'*'`, `'+'` or `'-'`. Default: `'*'`. */
	bullet?: '*' | '+' | '-';
	/**
	 * Marker of a bullet list right after another one, so the two don't merge. Must differ from `bullet`. Default:
	 * `'-'`, or `'*'` if `bullet` isn't `'*'`.
	 */
	bulletOther?: '*' | '+' | '-';
	/** Marker after list numbers: `'.'` or `')'`. Default: `'.'`. */
	bulletOrdered?: '.' | ')';
	/** Adds closing `#`s to headings. Default: `false`. */
	closeAtx?: boolean;
	/** Marker of emphasis: `'*'` or `'_'`. Default: `'*'`. */
	emphasis?: '*' | '_';
	/** Marker of code fences: `` '`' `` or `'~'`. Default: `` '`' ``. */
	fence?: '`' | '~';
	/** Counts list numbers up. `false` repeats the first number. Default: `true`. */
	incrementListMarker?: boolean;
	/**
	 * Indentation of list items: `'one'` space, a `'tab'` stop, or `'mixed'` (a tab stop only in loose lists and spread
	 * items). Default: `'one'`.
	 */
	listItemIndent?: 'one' | 'tab' | 'mixed';
	/** Quotes around link titles: `'"'` or `"'"`. Default: `'"'`. */
	quote?: '"' | "'";
	/** Always writes `[text](url)`, never `<url>`. Default: `false`. */
	resourceLink?: boolean;
	/** Marker of thematic breaks: `'*'`, `'-'` or `'_'`. Default: `'*'`. */
	rule?: '*' | '-' | '_';
	/** Underlines headings 1 and 2 instead of using `#`. Default: `false`. */
	setext?: boolean;
	/** Marker of strong text: `'*'` or `'_'`. Default: `'*'`. */
	strong?: '*' | '_';
	/** No blank lines between link definitions. Default: `false`. */
	tightDefinitions?: boolean;
	/** Starts footnote content on its own line. Default: `false`. */
	firstLineBlank?: boolean;
	/** Spaces between pipes and cell content. Default: `true`. */
	tableCellPadding?: boolean;
	/** Lines up the pipes of tables. Default: `true`. */
	tablePipeAlign?: boolean;
	/** Measures text to line up pipes, for example for wide characters. Default: `value => value.length`. */
	stringLength?: (value: string) => number;
};

// Unset `tableCellPadding` differs from `true`: cells are then escaped as if between pipes.
export type Settings = Required<Omit<MarkdownStyle, 'tableCellPadding'>> & Pick<MarkdownStyle, 'tableCellPadding'>;

// Validates the options like remark-stringify, where a falsy value means the default.
export function markdownSettings(style: MarkdownStyle): Settings {
	const bullet = check('bullet', style.bullet || '*', ['*', '+', '-']);
	const bulletOther = check('bulletOther', style.bulletOther || (bullet === '*' ? '-' : '*'), ['*', '+', '-']);

	if (bulletOther === bullet) {
		throw new Error(`picomark: \`bullet\` and \`bulletOther\` must differ, both are \`${bullet}\``);
	}

	return {
		bullet,
		bulletOther,
		bulletOrdered: check('bulletOrdered', style.bulletOrdered || '.', ['.', ')']),
		closeAtx: Boolean(style.closeAtx),
		emphasis: check('emphasis', style.emphasis || '*', ['*', '_']),
		fence: check('fence', style.fence || '`', ['`', '~']),
		incrementListMarker: style.incrementListMarker !== false,
		listItemIndent: check('listItemIndent', style.listItemIndent || 'one', ['one', 'tab', 'mixed']),
		quote: check('quote', style.quote || '"', ['"', "'"]),
		resourceLink: Boolean(style.resourceLink),
		rule: check('rule', style.rule || '*', ['*', '-', '_']),
		setext: Boolean(style.setext),
		strong: check('strong', style.strong || '*', ['*', '_']),
		tightDefinitions: Boolean(style.tightDefinitions),
		firstLineBlank: Boolean(style.firstLineBlank),
		tableCellPadding: style.tableCellPadding,
		tablePipeAlign: style.tablePipeAlign !== false,
		stringLength: style.stringLength || ((value) => value.length),
	};
}

function check<T extends string>(name: string, value: T, allowed: T[]): T {
	if (allowed.includes(value)) {
		return value;
	}

	throw new Error(`picomark: \`${name}\` must be one of ${allowed.map(codeSpan).join(', ')}, got ${describe(value)}`);
}

function codeSpan(value: string): string {
	return value.includes('`') ? '`` ' + value + ' ``' : '`' + value + '`';
}
