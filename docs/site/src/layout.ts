import template from './layout.html?raw';
import { fill } from './template.ts';
import theme from './theme.js?raw';

export const SITE = 'https://picomark.dev';

type Layout = {
	title: string;
	description: string;
	path: string;
	main: string;
	head?: string;
	/** The link in the header to mark as current. */
	section?: '/docs/getting-started' | '/docs/plugins' | '/playground';
};

export function layout({ title, description, path, main, head = '', section }: Layout): string {
	const page = section ? template.replace(`href="${section}"`, '$& aria-current="true"') : template;

	return fill(page, { title, description, url: SITE + path, theme: `<script>${theme}</script>`, head, main });
}
