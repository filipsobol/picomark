import { existsSync } from 'node:fs';
import { NAVIGATION } from '../src/navigation.ts';
import type { Plugin } from '@picomark/node';

const ROOT = new URL('../../../', import.meta.url);
const REPOSITORY = 'https://github.com/filipsobol/picomark/';
const PACKAGE = /^packages\/([^/]+)(\/README\.md)?$/;
const PAGES = new Set(NAVIGATION.flatMap(({ pages }) => pages.map(({ slug }) => slug)));

// The docs link to each other as files, so that the links also work on GitHub. Links from and to the READMEs of packages
// are GitHub URLs, so that they also work on npm. `extension` is that of the pages to link to, as each page is also
// published as Markdown.
export function siteLinks(extension: '' | '.md'): Plugin {
	const resolve = (url: string): string => {
		if (url.startsWith('#') || (URL.canParse(url) && !url.startsWith(REPOSITORY))) {
			return url;
		}

		const target = new URL(url, `${REPOSITORY}blob/main/docs/`);
		const path = target.pathname.replace(/^\/filipsobol\/picomark\/(blob|tree)\/main\//, '');
		const folder = PACKAGE.exec(path)?.[1];

		if (!folder && !path.startsWith('docs/')) {
			return target.href;
		}

		if (!existsSync(new URL(path, ROOT))) {
			throw new Error(`Broken link in the docs: ${url}`);
		}

		if (folder && !PAGES.has(folder)) {
			return target.href;
		}

		if (path.startsWith('docs/public/')) {
			return path.slice('docs/public'.length);
		}

		const page = folder ?? path.slice('docs/'.length).replace(/\.md$/, '');
		// On GitHub, `#readme` leads to the README below the list of files.
		const hash = target.hash === '#readme' ? '' : target.hash;

		return `/docs/${page}${extension}${hash}`;
	};

	return {
		name: 'site-links',
		link: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
		image: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
		definition: (node, ctx) => ctx.set(node, 'url', resolve(node.url)),
	};
}
