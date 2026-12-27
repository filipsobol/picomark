export type Page = { slug: string; title: string; description: string };
/** A link in the sidebar to a page that belongs to another group. */
export type Link = { slug: string; title: string; link: true };

/**
 * The pages of the documentation, in the order of the sidebar. `slug` is the file name in `docs/` without `.md`, or the
 * folder of a package in `packages/`, whose page is its README. Groups with `plugins` get their own sidebar, linked
 * from the header.
 */
export const NAVIGATION: { title: string; plugins?: true; pages: (Page | Link)[] }[] = [
	{
		title: 'Guide',
		pages: [
			{
				slug: 'getting-started',
				title: 'Getting started',
				description: 'Install picomark, pick an import, and convert Markdown and HTML.',
			},
			{
				slug: 'options',
				title: 'Options',
				description: 'Every option of picomark, with its default and the functions it works in.',
			},
			{ slug: 'plugins', title: 'Plugins', link: true },
			{
				slug: 'vite',
				title: 'Using with Vite',
				description: 'Import Markdown files as HTML and frontmatter, and export what plugins find in them.',
			},
			{
				slug: 'eslint-parser',
				title: 'Using with ESLint',
				description: 'Lint Markdown files faster by using picomark in @eslint/markdown.',
			},
			{
				slug: 'migrating',
				title: 'Migrating from unified',
				description: 'Move from remark and rehype to picomark in two steps.',
			},
			{
				slug: 'compatibility',
				title: 'Differences from unified',
				description: 'Where the output and API of picomark differ from remark and rehype.',
			},
		],
	},
	{
		title: 'Plugins',
		plugins: true,
		pages: [
			{
				slug: 'plugins',
				title: 'Available plugins',
				description: 'Ready-made plugins, such as heading IDs, code highlighting, alerts and math.',
			},
			{
				slug: 'plugin-heading-ids',
				title: 'Heading IDs',
				description: 'Give headings GitHub-style IDs, and add a link to each heading.',
			},
			{
				slug: 'plugin-toc',
				title: 'Table of contents',
				description: 'Add a table of contents to a document, or get its entries.',
			},
			{
				slug: 'plugin-highlight',
				title: 'Code highlighting',
				description: 'Highlight code blocks with Shiki, highlight.js, Prism or another highlighter.',
			},
			{
				slug: 'plugin-external-links',
				title: 'External links',
				description: 'Add rel and target to links that leave your site.',
			},
			{
				slug: 'plugin-alerts',
				title: 'Alerts',
				description: 'Show GitHub-style alerts, such as notes and warnings, as callout boxes.',
			},
			{
				slug: 'plugin-math',
				title: 'Math & MathML',
				description: 'Write formulas in Markdown and display them with KaTeX, or keep MathML formulas intact.',
			},
			{
				slug: 'plugin-directives',
				title: 'Directives',
				description: 'Add custom blocks, such as notes and warnings, to Markdown.',
			},
			{
				slug: 'plugin-cjk',
				title: 'CJK emphasis',
				description: 'Make bold and italic work next to punctuation in Chinese, Japanese and Korean text.',
			},
		],
	},
	{
		title: 'Plugin development',
		plugins: true,
		pages: [
			{
				slug: 'writing-plugins',
				title: 'Writing plugins',
				description: 'Your first plugin, common mistakes, recipes and plain syntax trees.',
			},
			{
				slug: 'plugin-api',
				title: 'Plugin API',
				description: 'Every hook, node type, context method and error, with examples.',
			},
		],
	},
	{
		title: 'Security',
		pages: [
			{
				slug: 'security',
				title: 'Security and limits',
				description: 'How to handle untrusted input, and the limits picomark enforces.',
			},
			{
				slug: 'trusted-types',
				title: 'Trusted Types',
				description: 'Using picomark on pages that enforce Trusted Types.',
			},
		],
	},
	{
		title: 'Project',
		pages: [
			{
				slug: 'benchmarks',
				title: 'Benchmarks',
				description: 'Speed, memory and bundle size compared with other Markdown libraries.',
			},
			{ slug: 'performance', title: 'Performance', description: 'How picomark stays fast.' },
			{ slug: 'changelog', title: 'Changelog', description: 'What changed in each release.' },
		],
	},
	{
		title: 'Contributing',
		pages: [
			{
				slug: 'architecture',
				title: 'Architecture overview',
				description: 'How picomark works inside, from input to output, and where to make a change.',
			},
			{
				slug: 'architecture-parser',
				title: 'Markdown parser',
				description: 'How Markdown becomes blocks, and text becomes links, emphasis and code.',
			},
			{
				slug: 'architecture-tree',
				title: 'Tree and plugins',
				description: 'How nodes are stored, and how plugins read and change them.',
			},
			{
				slug: 'architecture-html-output',
				title: 'HTML, mdast and hast output',
				description: 'How picomark writes HTML and makes plain syntax trees.',
			},
			{
				slug: 'architecture-markdown-output',
				title: 'Markdown output',
				description: 'How a tree is written as Markdown that reads back the same.',
			},
			{
				slug: 'architecture-html-input',
				title: 'HTML input',
				description: 'How HTML becomes a tree.',
			},
			{
				slug: 'architecture-packages',
				title: 'Packages, limits and tests',
				description: 'How the code is split up, what limits hostile input, and which tests prove what.',
			},
			{
				slug: 'development',
				title: 'Development guide',
				description: 'Priorities, conventions and commands for working on picomark.',
			},
		],
	},
];
