import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { markdownToMarkdown } from '@picomark/node';
import chart from '../../public/benchmarks/static-build-node.svg?raw';
import { siteLinks } from '../plugins/links.ts';
import { article } from './article.ts';
import { HEADERS } from './headers.ts';
import landing from './landing.html?raw';
import { SITE, layout } from './layout.ts';
import { NAVIGATION } from './navigation.ts';
import notFound from './not-found.html?raw';
import playground from './playground/playground.html?raw';
import { fill } from './template.ts';
import type { Files } from '../plugins/pages.ts';
import type { MarkdownPage } from './article.ts';
import type { Link, Page } from './navigation.ts';

const DESCRIPTION =
	"Turn Markdown into HTML that's safe by default, customize it with plugins, or convert HTML back to Markdown.";

const rendered = import.meta.glob<MarkdownPage>(
	['../../*.md', '../../../packages/*/README.md', '!../../../packages/{core,node,browser}/README.md'],
	{
		eager: true,
	},
);
const sources = import.meta.glob<string>(
	['../../*.md', '../../../packages/*/README.md', '!../../../packages/{core,node,browser}/README.md'],
	{
		eager: true,
		query: '?raw',
		import: 'default',
	},
);

const isPage = (page: Page | Link): page is Page => !('link' in page);
const docs = NAVIGATION.flatMap(({ pages }) => pages.filter(isPage));
const fileNames = new Map(Object.keys(rendered).map((file) => [basename(file.replace('/README.md', ''), '.md'), file]));
const unlisted = [...fileNames].filter(([name]) => !docs.some(({ slug }) => slug === name)).map(([, file]) => file);

if (unlisted.length > 0) {
	throw new Error(`Add these files to src/navigation.ts: ${unlisted.join(', ')}`);
}

const releases = readdirSync(new URL('../../public/releases/', import.meta.url))
	.map((name) => name.replace(/\.js$/, ''))
	// The first one is the default of the playground, so prereleases, such as `0.5.0-beta.0`, go last.
	.sort((a, b) => Number(a.includes('-')) - Number(b.includes('-')) || b.localeCompare(a, 'en', { numeric: true }));

// The production site is built from released code, so there `unreleased` would be the same as the latest release.
const versions = [
	...releases.map((version) => `<option>${version}</option>`),
	process.env.WORKERS_CI_BRANCH === 'release' ? '' : '<option value="unreleased">Unreleased</option>',
].join('');

export const files: Files = {
	'index.html': layout({
		title: 'picomark: a fast and safe Markdown processor for JavaScript',
		description: DESCRIPTION,
		path: '/',
		main: fill(landing, { chart }),
	}),
	'playground.html': layout({
		title: 'Playground | picomark',
		description: 'Try picomark in your browser, with every option and release.',
		path: '/playground',
		section: '/playground',
		head: '<script type="module" src="/src/playground/playground.ts"></script>',
		main: fill(playground, { versions }),
	}),
	'404.html': layout({
		title: 'Page not found | picomark',
		description: 'This page does not exist.',
		path: '/404',
		main: notFound,
	}),
	...Object.fromEntries(
		docs.flatMap((page) => {
			const file = fileNames.get(page.slug)!;

			return [
				[`docs/${page.slug}.html`, article(page, join('docs/site/src', file), rendered[file])],
				[
					`docs/${page.slug}.md`,
					markdownToMarkdown(sources[file], { bullet: '-', plugins: [siteLinks('.md')] }),
				],
			];
		}),
	),
	'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${['/', '/playground', ...docs.map(({ slug }) => `/docs/${slug}`)].map((path) => `<url><loc>${SITE}${path}</loc></url>`).join('\n')}
</urlset>
`,
	'llms.txt': `# picomark

> A fast and safe Markdown processor for JavaScript. ${DESCRIPTION}

${NAVIGATION.map(
	({ title, pages }) =>
		`## ${title}\n\n${pages
			.filter(isPage)
			.map((page) => `- [${page.title}](${SITE}/docs/${page.slug}.md): ${page.description}`)
			.join('\n')}`,
).join('\n\n')}
`,
	_headers: `/*
${Object.entries(HEADERS)
	.map(([name, value]) => `  ${name}: ${value}`)
	.join('\n')}

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/releases/*
  Cache-Control: public, max-age=3600
`,
	_redirects: '/docs /docs/getting-started 302\n',
};
