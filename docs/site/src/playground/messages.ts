import type { Finding } from './scan.ts';

export type Output = 'preview' | 'html' | 'markdown' | 'mdast' | 'hast';

export type Request = {
	version: string;
	from: 'markdown' | 'html';
	output: Output;
	input: string;
	options: Record<string, boolean | string>;
	/** Options of the enabled plugins, by the name of the plugin. */
	plugins: Record<string, Record<string, unknown>>;
};

/** The worker says when it has `loaded` picomark. Then it answers with a `result` or an `error`, and after the `result` of a preview, with what `scan` found. */
export type Response =
	| { type: 'loaded' }
	| { type: 'result'; text: string; time: number }
	| { type: 'findings'; findings: Finding[] }
	| { type: 'error'; message: string };
