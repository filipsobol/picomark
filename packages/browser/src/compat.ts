import { markdownToMdast } from '@picomark/core';
import { decodeEntity, requireDom } from './entity.ts';
import type { TreeOptions } from '@picomark/core';

/**
 * A unified parser plugin that replaces remark-parse, remark-gfm and remark-frontmatter, so an existing pipeline can
 * keep its remark and rehype plugins. It takes the options of `markdownToMdast`; picomark `plugins` run before the
 * unified ones. Parsing throws where there is no DOM.
 *
 * ```ts
 * unified().use(picomarkParse).use(remarkRehype).use(rehypeStringify);
 * ```
 */
export default function picomarkParse(this: { parser?: unknown }, options?: TreeOptions): undefined {
	this.parser = (document: string) => {
		requireDom();

		return markdownToMdast(document, options, decodeEntity);
	};
}
