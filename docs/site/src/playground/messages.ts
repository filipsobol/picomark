import type { Finding } from './scan.ts';

export type Output = 'preview' | 'html' | 'markdown' | 'mdast' | 'hast';

export type Request = {
	version: string;
	from: 'markdown' | 'html';
	output: Output;
	input: string;
	options: Record<string, boolean | string>;
	plugins: string[];
};

/** The worker says when it has `loaded` picomark. Then it answers with a `result` or an `error`, and after the `result` of a preview, with what `scan` found. */
export type Response =
	| { type: 'loaded' }
	| { type: 'result'; text: string; time: number }
	| { type: 'findings'; findings: Finding[] }
	| { type: 'error'; message: string };
