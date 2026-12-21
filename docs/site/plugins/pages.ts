import { join } from 'node:path';
import { createServer } from 'vite';
import type { Plugin, ViteDevServer } from 'vite';

/** Contents by file name, such as `docs/plugins.html`. */
export type Files = Record<string, string>;

const PAGES = '/src/pages.ts';

async function loadFiles(server: ViteDevServer): Promise<Files> {
	return (await server.ssrLoadModule(PAGES)).files;
}

/** Serves and builds the files that `src/pages.ts` renders. Vite treats the HTML ones as if they were on disk. */
export function pages(): Plugin {
	const html = new Map<string, string>();
	let files: Files = {};

	return {
		name: 'pages',
		async config(_, { command, isPreview }) {
			if (command !== 'build' || isPreview) {
				return;
			}

			const root = join(import.meta.dirname, '..');
			const server = await createServer({
				root,
				// Vite's own loader ignores the `@picomark/source` condition, so it would need built packages.
				configLoader: 'native',
				server: { middlewareMode: true, watch: null, hmr: false, ws: false },
				optimizeDeps: { noDiscovery: true },
				logLevel: 'error',
			});

			files = await loadFiles(server).finally(() => server.close());

			Object.entries(files)
				.filter(([name]) => name.endsWith('.html'))
				.forEach(([name, content]) => html.set(join(root, name), content));

			return { build: { rolldownOptions: { input: [...html.keys()] } } };
		},
		resolveId: (id) => (html.has(id) ? id : undefined),
		load: (id) => html.get(id),
		generateBundle() {
			Object.entries(files)
				.filter(([name]) => !name.endsWith('.html'))
				.forEach(([fileName, source]) => this.emitFile({ type: 'asset', fileName, source }));
		},
		// The pages are rendered on the server, so Vite doesn't know that the browser shows these files.
		hotUpdate({ modules, server }) {
			if (this.environment.name === 'ssr' && modules.length > 0) {
				server.ws.send({ type: 'full-reload' });
			}
		},
		configureServer(server) {
			return () => {
				server.middlewares.use(async (request, response, next) => {
					try {
						const path = new URL(request.originalUrl!, 'http://localhost').pathname;
						const current = await loadFiles(server);
						const name = [path.slice(1), `${path.slice(1) || 'index'}.html`, '404.html'].find((file) =>
							Object.hasOwn(current, file),
						)!;

						if (!name.endsWith('.html')) {
							response.end(current[name]);

							return;
						}

						response.statusCode = name === '404.html' ? 404 : 200;
						response.setHeader('Content-Type', 'text/html');
						response.end(await server.transformIndexHtml(path, current[name]));
					} catch (error) {
						next(error);
					}
				});
			};
		},
	};
}
