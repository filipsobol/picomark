import { existsSync } from 'node:fs';
import type { Plugin } from '@picomark/node';

const DOCS = new URL('../../', import.meta.url);
const REPOSITORY = 'https://github.com/filipsobol/picomark/blob/main/docs/';

// The docs link to each other as files, so that the links also work on GitHub. `extension` is that of the pages to link
// to, as each page is also published as Markdown.
export function siteLinks(extension: '' | '.md'): Plugin {
	const resolve = (url: string): string => {
		if (url.startsWith('#') || URL.canParse(url)) {
			return url;
		}

		const target = new URL(url, REPOSITORY);

		if (!target.href.startsWith(REPOSITORY)) {
			return target.href;
		}

		const path = target.pathname.slice(new URL(REPOSITORY).pathname.length);

		if (!existsSync(new URL(path, DOCS))) {
			throw new Error(`Broken link in the docs: ${url}`);
		}

		return path.startsWith('public/')
			? path.slice('public'.length)
			: `/docs/${path.replace(/\.md$/, extension)}${target.hash}`;
	};

	return {
		name: 'site-links',
		link: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
		image: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
		definition: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
	};
}
