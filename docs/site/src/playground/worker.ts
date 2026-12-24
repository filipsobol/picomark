import { scan } from './scan.ts';
import type * as library from './library.ts';
import type { Request, Response } from './messages.ts';

type Library = typeof library;

const UNRELEASED = 'unreleased';
const MAX_OUTPUT = 1_000_000;
const MAX_FINDINGS = 100;
const MAX_NAME = 100;
const MAX_SOURCE = 1000;

// First-party plugins by the option that takes them. `highlight` is missing, as it needs a highlighter.
const PLUGINS = {
	plugins: ['headingIds', 'toc', 'externalLinks', 'alerts'],
	syntax: ['math', 'mathml', 'directives', 'cjk'],
} as const;

const FUNCTIONS = {
	markdown: {
		preview: 'markdownToHtml',
		html: 'markdownToHtml',
		markdown: 'markdownToMarkdown',
		mdast: 'markdownToMdast',
		hast: 'markdownToHast',
	},
	html: { markdown: 'htmlToMarkdown', mdast: 'htmlToMdast' },
} as const;

function load(version: string): Promise<Library> {
	return version === UNRELEASED
		? import('./library.ts')
		: import(/* @vite-ignore */ new URL(`/releases/${version}.js`, location.origin).href);
}

function createPlugins(
	release: Library,
	names: readonly (keyof Library)[],
	enabled: Request['plugins'],
	version: string,
) {
	return names
		.filter((name) => name in enabled)
		.map((name) => {
			if (!(name in release)) {
				throw new Error(`picomark ${version} doesn't have the ${name} plugin`);
			}

			try {
				return (release[name] as (options: object) => never)(enabled[name]);
			} catch (error) {
				// Such as for an invalid regular expression, which Firefox doesn't include in the message.
				throw new Error(`${name}: ${error}`, { cause: error });
			}
		});
}

async function convert({ version, from, output, input, options, plugins }: Request): Promise<void> {
	const release = await load(version);

	respond({ type: 'loaded' });

	const functions: Partial<Record<string, keyof Library>> = FUNCTIONS[from];
	const run = release[functions[output]!] as (input: string, options: object) => unknown;
	const allOptions = {
		...options,
		plugins: createPlugins(release, PLUGINS.plugins, plugins, version),
		syntax: createPlugins(release, PLUGINS.syntax, plugins, version),
	};
	const start = performance.now();
	const result = run(input, allOptions);
	const time = performance.now() - start;
	const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);

	if (text.length > MAX_OUTPUT) {
		throw new Error(`The output is too large to show (${text.length.toLocaleString('en')} characters)`);
	}

	respond({ type: 'result', text, time });

	if (output === 'preview') {
		const findings = scan(text)
			.slice(0, MAX_FINDINGS)
			.map(({ element, attribute, source }) => ({
				element: element.slice(0, MAX_NAME),
				attribute: attribute.slice(0, MAX_NAME),
				source: source.slice(0, MAX_SOURCE),
			}));

		respond({ type: 'findings', findings });
	}
}

function respond(response: Response): void {
	postMessage(response);
}

addEventListener('message', ({ data }: MessageEvent<Request>) => {
	convert(data).catch((error: unknown) => respond({ type: 'error', message: String(error) }));
});
