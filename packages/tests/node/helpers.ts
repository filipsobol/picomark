import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { markdownToHtml } from '@picomark/node';
import type { MarkdownToHtmlOptions, Plugin } from '@picomark/node';

type Input = { name: string; markdown: string };

export const readJson = <T>(file: string): T =>
	JSON.parse(readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'));

/** Plain data without `undefined` fields, as deepEqual compares them. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Runs the plugin path without changing the tree. */
export const noop: Plugin = { name: 'noop', text() {} };

/** Renders through the direct path, checks that the plugin path renders the same, and returns the HTML. */
export function renderBoth(markdown: string, options?: MarkdownToHtmlOptions): string {
	const html = markdownToHtml(markdown, options);

	expect(markdownToHtml(markdown, { ...options, plugins: [noop] }), 'plugin path').toBe(html);

	return html;
}

export const fixtures: Input[] = ['small', 'medium', 'gfm', 'chat'].map((name) => ({
	name,
	markdown: readFileSync(new URL(`../../../bench/fixtures/${name}.md`, import.meta.url), 'utf8'),
}));

/** The examples of a spec file, named by file and example number (or index, for footnotes.json). */
export const examples = (file: string): Input[] =>
	readJson<{ example?: number; markdown: string }[]>(file).map(({ example, markdown }, i) => ({
		name: `${file} ${example ?? i}`,
		markdown,
	}));
