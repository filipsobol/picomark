import { toHtml as coreToHtml } from '@picomark/core/lite';
import { decodeEntity } from './entity.ts';
import type { LiteOptions } from '@picomark/core/lite';

export type { LiteOptions as Options };

/**
 * Converts Markdown to HTML, like `toHtml` from the main entry, but only with syntax plugins, so it loads faster and
 * makes smaller bundles. It doesn't sanitize the HTML. Throws if the output would get far too big.
 */
export function toHtml(markdown: string, options?: LiteOptions): string {
	return coreToHtml(markdown, options, decodeEntity);
}
