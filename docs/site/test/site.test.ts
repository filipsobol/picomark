import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';
import { chromium, firefox } from 'playwright';
import sharp from 'sharp';
import { build, preview } from 'vite';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { HEADERS } from '../src/headers.ts';
import { disableConnections } from '../src/playground/preview.ts';
import type { DefaultTreeAdapterTypes } from 'parse5';
import type { Browser, Page } from 'playwright';
import type { PreviewServer } from 'vite';
import type { ExpectStatic } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

let server: PreviewServer;
let url: string;

beforeAll(async () => {
	await build({ root: ROOT, configLoader: 'native', logLevel: 'error' });
	server = await preview({ root: ROOT, configLoader: 'native', preview: { port: 0 } });
	url = server.resolvedUrls!.local[0];
}, 60_000);

afterAll(() => server.close());

function attributes(file: string, names: string[]): string[] {
	const values: string[] = [];

	const visit = (node: DefaultTreeAdapterTypes.Node) => {
		if ('attrs' in node) {
			values.push(...node.attrs.filter(({ name }) => names.includes(name)).map(({ value }) => value));
		}

		if ('childNodes' in node) {
			node.childNodes.forEach(visit);
		}
	};

	visit(parse(readFileSync(join(DIST, file), 'utf8')));

	return values;
}

test('links inside the site lead somewhere', ({ expect }) => {
	const pages = readdirSync(DIST, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.html'));
	const broken = pages.flatMap((page) =>
		attributes(page, ['href', 'src'])
			.filter((link) => link.startsWith('/') || link.startsWith('#'))
			.filter((link) => {
				const [path, hash] = link.split('#');
				const file = [page, `${path}.html`, join(path, 'index.html'), path].find((name, i) =>
					i === 0 ? path === '' : path !== '' && name.includes('.') && existsSync(join(DIST, name)),
				);

				return !file || (hash && !attributes(file, ['id']).includes(decodeURIComponent(hash)));
			})
			.map((link) => `${page}: ${link}`),
	);

	expect(pages.length).toBeGreaterThan(10);
	expect(broken).toEqual([]);
});

test('the header marks the section of the page', ({ expect }) => {
	const current = (file: string) => {
		const values = attributes(file, ['href', 'aria-current']);

		return values[values.indexOf('true') - 1];
	};

	expect(current('docs/security.html')).toBe('/docs/getting-started');
	expect(current('docs/plugin-api.html')).toBe('/docs/plugins');
	expect(current('playground.html')).toBe('/playground');
	expect(current('index.html')).toBeUndefined();
});

test('every page has its own social preview image', async ({ expect }) => {
	const pages = readdirSync(DIST, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.html'));
	const images = pages.flatMap((page) =>
		attributes(page, ['content']).filter((content) => content.startsWith('https://picomark.dev/og/')),
	);

	expect(new Set(images).size).toBe(pages.length);

	for (const image of images) {
		expect(await sharp(join(DIST, new URL(image).pathname)).metadata()).toMatchObject({
			format: 'png',
			width: 1200,
			height: 630,
		});
	}
});

test('links to docs and packages on GitHub lead to pages of the site instead', ({ expect }) => {
	const onGitHub = readdirSync(join(DIST, 'docs'))
		.filter((file) => file.endsWith('.html'))
		.flatMap((page) => attributes(join('docs', page), ['href']))
		.filter((link) =>
			/^https:\/\/github\.com\/filipsobol\/picomark\/(blob|tree)\/main\/(docs|packages\/(?!(core|node|browser|tests)([/#]|$)))/.test(
				link,
			),
		);

	expect(onGitHub).toEqual([]);
});

test('production sends the same headers as the preview server of the tests', ({ expect }) => {
	const [rule] = readFileSync(join(DIST, '_headers'), 'utf8').split('\n\n');

	expect(rule.split('\n')).toEqual(['/*', ...Object.entries(HEADERS).map(([name, value]) => `  ${name}: ${value}`)]);
});

// Browsers under test don't preconnect, so this can't be seen in their requests.
test('the preview has no elements that connect to servers in spite of the policy', ({ expect }) => {
	expect(
		disableConnections(
			'<LINK rel=preconnect href="//a"><meta><iframe srcdoc="x"></iframe><frame src="//a"><a href="//a">link</a><article>',
		),
	).toBe(
		'<x-LINK rel=preconnect href="//a"><x-meta><x-iframe srcdoc="x"></x-iframe><x-frame src="//a"><x-a href="//a">link</x-a><article>',
	);
});

const HOSTILE = `<script>parent.document.title = 'hacked'; document.title = 'ran'</script>
<img src="https://attacker.example/a.png" onerror="document.body.dataset.ran = 1">
<meta http-equiv="refresh" content="0;url=https://attacker.example/refresh">

[link](https://attacker.example/link) <a id="top" href="https://attacker.example/top" target="_top">top</a>`;

describe.concurrent.each([
	['chromium', chromium],
	['firefox', firefox],
])('playground in %s', (_, type) => {
	let browser: Browser;
	const requests: string[] = [];

	const open = async (state: Record<string, string>) => {
		const page = await browser.newPage();

		page.setDefaultTimeout(10_000);
		// Only sees requests that the page is allowed to make.
		await page.route('https://attacker.example/**', (route) => {
			requests.push(route.request().url());

			return route.abort();
		});
		await page.goto(`${url}playground${state.input === undefined ? '' : `#${new URLSearchParams(state)}`}`);

		return page;
	};

	// Concurrent tests need the `expect` of their own context.
	const status = (page: Page, expect: ExpectStatic) => expect.poll(() => page.locator('#status').textContent());

	beforeAll(async () => {
		browser = await type.launch();
	});

	afterAll(() => browser.close());

	test('converts the example with every release', async ({ expect }) => {
		const page = await open({});

		await status(page, expect).toContain('Converted');

		const versions = await page
			.locator('[name=version] option')
			.evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));

		expect(versions).toContain('unreleased');
		await page.getByText('HTML', { exact: true }).last().click();

		for (const version of versions) {
			await page.locator('[name=version]').selectOption(version);
			await page.locator('[name=input]').fill(`# ${version}`);
			await expect.poll(() => page.locator('#text').textContent()).toBe(`<h1>${version}</h1>\n`);
		}
	});

	test('enables only the plugins and options that the version has', async ({ expect }) => {
		const page = await open({ input: 'a\nb', output: 'html', version: '0.2.0', breaks: '1', cjk: '1' });
		const version = page.locator('[name=version]');
		const output = () => page.locator('#text').textContent();

		await page.locator('#run').click();
		await expect.poll(output).toBe('<p>a\nb</p>\n');
		expect(await page.locator('[name=breaks]').isDisabled()).toBe(true);
		expect(await page.getByText('always keep raw HTML').isVisible()).toBe(true);

		// The choice comes back with a version that has it.
		await version.selectOption('0.4.0');
		await expect.poll(output).toBe('<p>a<br />\nb</p>\n');

		await version.selectOption('0.5.0');
		expect(await page.getByText('always keep raw HTML').isVisible()).toBe(false);

		const releases = readdirSync(join(DIST, 'releases')).map((file) => file.replace('.js', ''));

		for (const release of releases) {
			await version.selectOption(release);

			const library: object = await import(join(DIST, 'releases', `${release}.js`));
			const plugins = await page
				.locator('[data-plugin]')
				.evaluateAll((inputs) => (inputs as HTMLInputElement[]).map(({ name, disabled }) => [name, !disabled]));

			expect(plugins).toEqual(plugins.map(([name]) => [name, (name as string) in library]));
		}
	});

	test('keeps hostile links contained', async ({ expect }) => {
		const page = await open({ input: HOSTILE });

		// Nothing happens before the click, even when the options or the theme change.
		// 0.4.1 is the last release that keeps raw HTML by default.
		await page.locator('[name=version]').selectOption('0.4.1');
		await page.locator('#theme').click();
		await page.waitForTimeout(300);
		expect(await page.locator('iframe').count()).toBe(0);
		expect(page.workers()).toEqual([]);

		await page.locator('#run').click();
		await expect.poll(() => page.locator('#count').textContent()).toBe('2');

		const frame = page.frameLocator('iframe');

		// Enough for the refresh and the scripts to act, if they could.
		await page.waitForTimeout(300);

		expect(await page.locator('iframe').getAttribute('sandbox')).toBe('');
		expect(await page.title()).toBe('Playground | picomark');
		expect(await frame.locator('body').getAttribute('data-ran')).toBeNull();
		expect(await frame.locator('#top').count()).toBe(1);
		expect(await frame.locator('a').count()).toBe(0);
		expect(page.url()).toContain(url);
		expect(requests).toEqual([]);
	});

	test('limits the input of links, the input and the preview', async ({ expect }) => {
		const page = await open({ input: 'a'.repeat(10_001) });

		await status(page, expect).toContain('too large to open');
		expect(await page.locator('[name=input]').inputValue()).toBe('');
		expect(await page.locator('#run').isVisible()).toBe(false);

		await page.locator('[name=input]').fill('a '.repeat(100_001));
		await status(page, expect).toContain('too large to preview');
		expect(await page.locator('iframe').count()).toBe(0);

		await page.locator('[name=input]').fill('a '.repeat(250_001));
		await status(page, expect).toContain('input is too large');
	});

	test('stops a conversion that takes too long', async ({ expect }) => {
		const page = await open({ input: 'a' });

		await page.route('**/releases/*', (route) =>
			route.fulfill({
				contentType: 'text/javascript',
				body: 'export function markdownToHtml() { while (true); }',
			}),
		);
		await page.locator('#run').click();
		await status(page, expect).toBe('Stopped after 5 seconds.');
		// Chromium gives a busy worker 2 seconds before it kills it.
		await expect.poll(() => page.workers()).toEqual([]);
	});

	test('remembers the chosen theme', async ({ expect }) => {
		const page = await open({});
		const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

		expect(await scheme()).toBe('light dark');
		await page.locator('#theme').click();
		expect(await scheme()).toBe('dark');
		await page.reload();
		expect(await scheme()).toBe('dark');
		await page.locator('#theme').click();
		expect(await scheme()).toBe('light');
	});

	test('shows the preview in the theme of the site', async ({ expect }) => {
		const page = await open({});
		const background = () =>
			page
				.frameLocator('iframe')
				.locator('html')
				.evaluate((html) => getComputedStyle(html).backgroundColor);

		await expect.poll(background).toBe('rgb(255, 255, 255)');
		await page.locator('#theme').click();
		await expect.poll(background).toBe('rgb(30, 31, 36)');
	});

	test('says what it waits for when a release loads slowly', async ({ expect }) => {
		const page = await open({ input: 'a' });
		const release = Promise.withResolvers<void>();

		await page.route('**/releases/*', async (route) => {
			await release.promise;
			await route.continue();
		});
		await page.locator('#run').click();
		await page.locator('#busy').waitFor();
		expect(await page.locator('#step').textContent()).toMatch(/^Loading picomark \d/);
		release.resolve();
		await status(page, expect).toContain('Converted');
		expect(await page.locator('#busy').isVisible()).toBe(false);
	});

	test('restores options from a link, and ignores values it does not know', async ({ expect }) => {
		const page = await open({
			input: '* a\n\n*b* $x$',
			output: 'markdown',
			bullet: '-',
			emphasis: 'x',
			math: '1',
			version: '../evil',
		});

		await page.locator('#run').click();
		await expect.poll(() => page.locator('#text').textContent()).toBe('- a\n\n*b* $x$\n');
	});

	test('displays MathML formulas only with `allowDangerousHtml`', async ({ expect }) => {
		const page = await open({
			input: '<math><mi>a</mi><mo>*</mo><mi>b</mi><mo>*</mo><mfrac><mn>1</mn><mn>2</mn></mfrac></math>',
			mathml: '1',
			version: 'unreleased',
		});
		const frame = page.frameLocator('iframe');

		await page.locator('#run').click();
		await expect.poll(() => frame.locator('p').textContent()).toContain('<math><mi>a</mi><mo>*</mo>');
		expect(await frame.locator('math').count()).toBe(0);

		await page.locator('[name=allowDangerousHtml]').check();
		await expect.poll(() => frame.locator('math').textContent()).toBe('a*b*12');

		// A fraction, with its numerator above its denominator.
		const [numerator, denominator] = await frame
			.locator('mn')
			.evaluateAll((numbers) => numbers.map((number) => number.getBoundingClientRect().top));

		expect(numerator).toBeLessThan(denominator);
	});

	test('shows the options of the plugins that are on, and applies them', async ({ expect }) => {
		const page = await open({});
		const prefix = page.getByRole('group', { name: 'headingIds options' }).getByLabel('prefix');
		const output = () => page.locator('#text').textContent();

		await page.locator('[name=input]').fill('# Contents\n\n# A\n\n[b](https://b.c)');
		await page.getByText('HTML', { exact: true }).last().click();
		expect(await page.locator('.plugin-options').filter({ visible: true }).count()).toBe(0);

		await page.locator('[name=headingIds]').check();
		await prefix.fill('h-');
		await page.locator('[name="headingIds.autolink"]').selectOption('wrap');
		await expect.poll(output).toContain('<h1 id="h-a"><a href="#h-a">A</a></h1>');

		await page.locator('[name=headingIds]').uncheck();
		expect(await prefix.isVisible()).toBe(false);
		await expect.poll(output).toContain('<h1>A</h1>');

		await page.locator('[name=externalLinks]').check();
		await page.locator('[name="externalLinks.rel"]').fill('');
		await page.locator('[name="externalLinks.target"]').selectOption('_blank');
		await expect.poll(output).toContain('<a href="https://b.c" target="_blank">');
		await page.locator('[name="externalLinks.protocols"]').fill('http mailto');
		await expect.poll(output).toContain('<a href="https://b.c">');

		await page.locator('[name=toc]').check();
		await page.locator('[name="toc.heading"]').fill('contents');
		await expect.poll(output).toContain('<li>');
		await page.locator('[name="toc.heading"]').fill('b');
		await expect.poll(output).not.toContain('<li>');
		await page.locator('[name="toc.heading"]').fill('(');
		await status(page, expect).toContain('toc: SyntaxError');
	});

	test('restores plugin options from a link, and ignores invalid ones', async ({ expect }) => {
		const page = await open({
			input: '# Contents\n\n# A\n\n## B\n\n## C',
			output: 'markdown',
			toc: '1',
			'toc.heading': 'contents',
			'toc.maxDepth': '7',
			'toc.skip': 'b',
			'toc.ordered': '1',
			'toc.prefix': 'x'.repeat(201),
			'toc.onEntries': 'alert(1)',
			'headingIds.autolink': 'evil',
		});
		const list = '# Contents\n\n1. [A](#a)\n   1. [C](#c)\n\n# A\n\n## B\n\n## C\n';

		await page.locator('#run').click();
		await expect.poll(() => page.locator('#text').textContent()).toBe(list);

		await page.locator('#copy').click();

		const params = new URLSearchParams(new URL(page.url()).hash.slice(1));

		expect([...params].filter(([name]) => name.includes('.'))).toEqual([
			['toc.heading', 'contents'],
			['toc.skip', 'b'],
			['toc.ordered', '1'],
		]);

		await page.locator('#start-over').click();
		await status(page, expect).toContain('Converted');
		expect(await page.locator('[name="toc.skip"]').inputValue()).toBe('');
		expect(await page.locator('[name="toc.ordered"]').isChecked()).toBe(false);
	});

	test('stops a slow regular expression from a link', async ({ expect }) => {
		const page = await open({ input: `# ${'a'.repeat(50)}`, toc: '1', 'toc.heading': '(a+)+b' });

		expect(page.workers()).toEqual([]);
		await page.locator('#run').click();
		await status(page, expect).toBe('Stopped after 5 seconds.');
	});
});
