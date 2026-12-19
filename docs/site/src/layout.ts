import template from './layout.html?raw';
import { fill } from './template.ts';
import theme from './theme.js?raw';

export const SITE = 'https://picomark.dev';

type Layout = { title: string; description: string; path: string; main: string; head?: string };

export function layout({ title, description, path, main, head = '' }: Layout): string {
	return fill(template, { title, description, url: SITE + path, theme: `<script>${theme}</script>`, head, main });
}
