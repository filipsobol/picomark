// What picomark's own syntax packages build on. Not for use outside of picomark: it may change in any release.

export { attributeHtml, attributeName, attributeValue, checkTagName, propertyName } from './common/attributes.ts';
export { describe } from './common/describe.ts';
// TODO(0.6.0): remove LABEL and PARAGRAPH. Only `@picomark/plugin-directives` 0.5.0 imports them.
export { DIRECTIVE, INLINE_MATH, LABEL, MATH, PARAGRAPH } from './common/kinds.ts';
export { encodeLeadingSpace, freeRun, longestStreak } from './markdown/text.ts';
export { unescapeMarkdown } from './syntax/character-reference.ts';
export { openDirective } from './syntax/directive.ts';
export { TAB_WIDTH, escapeHtml, skipRun } from './syntax/shared.ts';
export type { AttributeValue } from './common/attributes.ts';
export type { DirectiveSyntax, Syntax, SyntaxHooks } from './common/syntax.ts';
