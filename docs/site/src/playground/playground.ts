import { createPreview } from './preview.ts';
import { readControls, readParams, writeParams } from './state.ts';
import type { Request, Response } from './messages.ts';
import type { Finding } from './scan.ts';

const MAX_INPUT = 500_000;
// Much lower, as a link fills the input before the click, and some text, such as with many scripts or directions, is slow to lay out.
const MAX_LINK_INPUT = 10_000;
const TIMEOUT = 5000;
const TYPING_DELAY = 200;

const EXAMPLE = `# Hello, picomark!

Edit this **Markdown**, or pick another output.

- [x] Tables, task lists and other GFM
- [ ] A [link](https://picomark.dev) and a footnote[^1]

| Option | Default |
| --- | --- |
| \`gfm\` | \`true\` |

\`\`\`js
markdownToHtml('# Hello');
\`\`\`

Raw HTML shows as text, such as <kbd>Ctrl</kbd>, unless you allow it.

[^1]: Footnotes are on by default too.
`;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = byId<HTMLFormElement>('playground');
const input = form.elements.namedItem('input') as HTMLTextAreaElement;
const preview = byId('preview');
const text = byId('text');
const shared = byId('shared');
const status = byId('status');
const busy = byId('busy');
const step = byId('step');
const scripts = byId('scripts');

const { dataset } = document.documentElement;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

let worker: Worker | undefined;
let typing: number | undefined;
let timeout: number | undefined;

function stop(): void {
	clearTimeout(typing);
	clearTimeout(timeout);
	worker?.terminate();
	worker = undefined;
	busy.hidden = true;
}

function showText(value: string): void {
	text.textContent = value;
	text.hidden = false;
	preview.hidden = true;
	preview.replaceChildren();
}

function showError(message: string): void {
	showText('');
	status.textContent = message;
}

function showPreview(html: string): void {
	const frame = createPreview(html, dataset.theme ?? (systemDark.matches ? 'dark' : 'light'));

	if (!frame) {
		showError('The output is too large to preview. The HTML tab still shows it.');

		return;
	}

	preview.replaceChildren(frame);
	preview.hidden = false;
	text.hidden = true;
}

function showFindings(findings: Finding[]): void {
	byId('count').textContent = String(findings.length);
	byId('findings').replaceChildren(
		...findings.map(({ element, attribute, source }) => {
			const item = document.createElement('li');
			const code = document.createElement('pre');

			code.className = 'font-mono whitespace-pre-wrap break-all';
			code.textContent = source;
			item.append(`<${element}>${attribute && ` ${attribute}`}`, code);

			return item;
		}),
	);
	scripts.hidden = false;
}

function receive(response: Exclude<Response, { type: 'loaded' }>, request: Request): void {
	if (response.type === 'findings') {
		showFindings(response.findings);
		clearTimeout(timeout);

		return;
	}

	if (response.type === 'error') {
		showError(response.message);
		clearTimeout(timeout);

		return;
	}

	status.textContent = `Converted in ${response.time.toFixed(1)} ms`;

	if (request.output === 'preview') {
		showPreview(response.text);
	} else {
		showText(response.text);
		clearTimeout(timeout);
	}
}

function run(): void {
	// A new worker for each run, so that a slow earlier one can't delay it or answer in its place.
	stop();
	shared.hidden = true;
	scripts.hidden = true;

	if (input.value.length > MAX_INPUT) {
		showError(`The input is too large (over ${MAX_INPUT.toLocaleString('en')} characters).`);

		return;
	}

	const request = readControls(form);
	let converted = false;

	const timeOut = () => {
		stop();

		if (converted) {
			status.textContent = 'Looking for scripts took too long.';
		} else {
			showError(`Stopped after ${TIMEOUT / 1000} seconds.`);
		}
	};

	worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
	worker.addEventListener('message', ({ data }: MessageEvent<Response>) => {
		if (data.type === 'loaded') {
			step.textContent = 'Converting…';
			timeout = window.setTimeout(timeOut, TIMEOUT);

			return;
		}

		busy.hidden = true;
		converted ||= data.type === 'result';
		receive(data, request);
	});
	worker.addEventListener('error', () => {
		stop();
		showError('The conversion failed to start or ran out of memory.');
	});
	status.textContent = '';
	step.textContent = `Loading picomark ${request.version}…`;
	busy.hidden = false;
	worker.postMessage(request);
}

function updateControls(): void {
	const version = (form.elements.namedItem('version') as HTMLSelectElement).value;

	// `unreleased` sorts after every version.
	form.querySelectorAll<HTMLLabelElement>('label[data-since]').forEach((label) => {
		const isAvailable = version.localeCompare(label.dataset.since!, 'en', { numeric: true }) >= 0;

		(label.control as HTMLInputElement).disabled = !isAvailable;
	});

	// Only some outputs exist for HTML input.
	const fromHtml = (form.elements.namedItem('from') as HTMLSelectElement).value === 'html';
	const outputs = [...form.querySelectorAll<HTMLInputElement>('[name=output]')];

	outputs.forEach((output) => {
		output.disabled = fromHtml && output.value !== 'markdown' && output.value !== 'mdast';
	});

	if (outputs.some((output) => output.checked && output.disabled)) {
		outputs.find((output) => output.value === 'markdown')!.checked = true;
	}
}

function open(): void {
	const params = new URLSearchParams(location.hash.slice(1));
	const tooLarge = (params.get('input')?.length ?? 0) > MAX_LINK_INPUT;

	if (tooLarge) {
		params.delete('input');
	}

	stop();
	readParams(form, params);
	updateControls();

	if (location.hash.length > 1) {
		// Anyone can make a link, so its content waits for a click.
		showError(tooLarge ? 'The input in this link is too large to open.' : '');
		scripts.hidden = true;
		shared.hidden = tooLarge;

		return;
	}

	input.value = EXAMPLE;
	run();
}

form.addEventListener('submit', (event) => event.preventDefault());

form.addEventListener('input', (event) => {
	updateControls();

	if (!shared.hidden) {
		return;
	}

	clearTimeout(typing);
	typing = window.setTimeout(run, event instanceof InputEvent ? TYPING_DELAY : 0);
});

byId('run').addEventListener('click', run);

byId('start-over').addEventListener('click', () => {
	history.replaceState(null, '', location.pathname);
	open();
});

byId('copy').addEventListener('click', async () => {
	if (input.value.length > MAX_LINK_INPUT) {
		status.textContent = `The input is too large for a link (over ${MAX_LINK_INPUT.toLocaleString('en')} characters).`;

		return;
	}

	history.replaceState(null, '', `#${writeParams(form)}`);

	try {
		await navigator.clipboard.writeText(location.href);
		status.textContent = 'Link copied.';
	} catch {
		status.textContent = 'Copy the link from the address bar.';
	}
});

// On wide screens, the settings are a sidebar that's always open.
const wide = matchMedia('(width >= 64rem)');

const updateSettings = () => {
	byId<HTMLDetailsElement>('settings').open = wide.matches;
};

wide.addEventListener('change', updateSettings);
updateSettings();

// The preview can't follow the theme on its own, as it's isolated from the page.
const updatePreview = () => {
	if (!preview.hidden) {
		run();
	}
};

systemDark.addEventListener('change', updatePreview);
new MutationObserver(updatePreview).observe(document.documentElement, { attributeFilter: ['data-theme'] });

addEventListener('hashchange', open);
open();
