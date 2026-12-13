import { toHtml as coreToHtml } from '@picomark/core/lite';
import { decodeEntity, requireDom } from './entity.ts';
import type { LiteOptions } from '@picomark/core/lite';

export type { LiteOptions as Options };

/**
 * Converts Markdown to HTML, like `toHtml` from the main entry, but only with syntax plugins, so it loads faster and
 * makes smaller bundles. It doesn't sanitize the HTML. Throws if the output would get far too big, or where there is no DOM,
 * such as in Web Workers.
 */
export function toHtml(markdown: string, options?: LiteOptions): string {
	requireDom();

	return coreToHtml(markdown, options, decodeEntity);
}
