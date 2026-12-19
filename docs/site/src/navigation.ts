export type Page = { slug: string; title: string; description: string };

/** The pages of the documentation, in the order of the sidebar. `slug` is the file name in `docs/` without `.md`. */
export const NAVIGATION: { title: string; pages: Page[] }[] = [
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
		pages: [
			{
				slug: 'plugins',
				title: 'First-party plugins',
				description: 'Ready-made plugins, such as heading ids, code highlighting, alerts and math.',
			},
			{
				slug: 'writing-plugins',
				title: 'Writing plugins',
				description: 'The plugin API, recipes and plain syntax trees.',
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
			{
				slug: 'development',
				title: 'Development guide',
				description: 'Priorities, conventions and commands for working on picomark.',
			},
			{ slug: 'changelog', title: 'Changelog', description: 'What changed in each release.' },
		],
	},
];
