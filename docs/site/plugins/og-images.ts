import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import satori from 'satori';
import sharp from 'sharp';
import type { DefaultTreeAdapterTypes } from 'parse5';
import type { SatoriOptions } from 'satori';
import type { Plugin } from 'vite';

type Card = { title: string; description: string };
type Style = Record<string, string | number>;

const WIDTH = 1200;
const HEIGHT = 630;
const TITLE_SUFFIX = ' | picomark';

const read = (path: string): Buffer => readFileSync(new URL(import.meta.resolve(path)));

// Satori doesn't read WOFF2.
const FONTS: SatoriOptions['fonts'] = [
	{ name: 'Fraunces', weight: 600, data: read('@fontsource/fraunces/files/fraunces-latin-600-normal.woff') },
	{ name: 'Inter', weight: 400, data: read('@fontsource/inter/files/inter-latin-400-normal.woff') },
	{ name: 'Inter', weight: 600, data: read('@fontsource/inter/files/inter-latin-600-normal.woff') },
];
// public/logo.svg without its background, and with a paler black, so that it doesn't compete with the title.
const LOGO = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="22 26 82 76" width="82" height="76">
	<path d="M36 26H49L35 102H22z" fill="#DBD6CB"/>
	<circle cx="76" cy="54" r="22" fill="none" stroke="#DBD6CB" stroke-width="12"/>
	<circle cx="76" cy="54" r="7.5" fill="#E4572E"/>
</svg>`)}`;
// The title and description of the landing page repeat the name, which is already in the image.
const LANDING: Card = {
	title: 'A fast and safe Markdown processor for JavaScript',
	description: 'Turn Markdown into HTML and back, and customize it with plugins.',
};

const box = (style: Style, children: unknown) => ({
	type: 'div',
	key: null,
	props: { style: { display: 'flex', ...style }, children },
});

/** Social networks don't show SVG images, so the drawing becomes a PNG. */
async function render({ title, description }: Card): Promise<Buffer> {
	const svg = await satori(
		box(
			{
				width: '100%',
				height: '100%',
				boxSizing: 'border-box',
				flexDirection: 'column',
				justifyContent: 'space-between',
				// X shows the title of the page over the bottom left corner.
				padding: '72px 72px 136px',
				background: '#F6F0E4',
				color: '#181716',
				fontFamily: 'Inter',
			},
			[
				{
					type: 'img',
					props: { src: LOGO, width: 539, height: 500, style: { position: 'absolute', top: 65, left: 730 } },
				},
				box({ fontSize: 32, fontWeight: 600 }, 'picomark'),
				box({ flexDirection: 'column', width: 630 }, [
					box(
						{
							fontFamily: 'Fraunces',
							fontSize: title.length > 20 ? 60 : 84,
							fontWeight: 600,
							lineHeight: 1.08,
						},
						title,
					),
					box({ marginTop: 26, fontSize: 31, lineHeight: 1.4, color: '#5C5851' }, description),
				]),
			],
		),
		{ width: WIDTH, height: HEIGHT, fonts: FONTS },
	);

	return sharp(Buffer.from(svg)).png({ palette: true }).toBuffer();
}

function readHead(html: string): Card & { url: URL } {
	const [root] = parse(html).childNodes.filter(
		(node) => node.nodeName === 'html',
	) as DefaultTreeAdapterTypes.Element[];
	const [head] = root.childNodes as DefaultTreeAdapterTypes.Element[];
	const elements = head.childNodes.filter((node) => 'attrs' in node);
	const attribute = (key: string, value: string, name: string) =>
		elements
			.find(({ attrs }) => attrs.some((attr) => attr.name === key && attr.value === value))!
			.attrs.find((attr) => attr.name === name)!.value;

	return {
		title: attribute('property', 'og:title', 'content').replace(TITLE_SUFFIX, ''),
		description: attribute('property', 'og:description', 'content'),
		url: new URL(attribute('rel', 'canonical', 'href')),
	};
}

/** Draws a social preview image for every HTML page from its title and description, and links to it from the page. */
export function ogImages(): Plugin {
	const cards = new Map<string, Card>();

	return {
		name: 'og-images',
		apply: 'build',
		transformIndexHtml: {
			// Other hooks run after this plugin's `generateBundle`, which needs the cards.
			order: 'pre',
			handler(html, { path }) {
				const { url, ...card } = readHead(html);
				const fileName = `og${path.replace('.html', '.png')}`;

				cards.set(fileName, path === '/index.html' ? LANDING : card);

				return [
					{ property: 'og:image', content: new URL(`/${fileName}`, url).href },
					{ property: 'og:image:width', content: `${WIDTH}` },
					{ property: 'og:image:height', content: `${HEIGHT}` },
					{ name: 'twitter:card', content: 'summary_large_image' },
				].map((attrs) => ({ tag: 'meta', attrs, injectTo: 'head' }));
			},
		},
		async generateBundle() {
			await Promise.all(
				[...cards].map(async ([fileName, card]) =>
					this.emitFile({ type: 'asset', fileName, source: await render(card) }),
				),
			);
		},
	};
}
