// The public pages' build step (src/pages/render.tsx has the pages): a Vite plugin, used by vite.config.ts, that
// writes each page and the site map into the build as plain files, and answers their addresses in development.
// Cloudflare Pages serves about.html at /about. Unit-tested by scripts/tests/pages.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, transformWithEsbuild } from 'vite';
import type { Plugin, ViteDevServer } from 'vite';
import { stageMetaTags } from './stage.ts';

type Render = typeof import('../src/pages/render');
type Build = import('../src/pages/render').Build;
type PublicPage = import('../src/pages/render').PublicPage;

const load = (server: ViteDevServer): Promise<Render> => server.ssrLoadModule('/src/pages/render.tsx') as Promise<Render>;

/** The app's own data, which the pages' places and figures come from. */
const readData = (file: string): unknown => JSON.parse(fs.readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'));

/** The pages, and the files to serve by name: europe.html, about.html and so on, and sitemap.xml. */
const drawPages = async ({ allPages, pageStyles, renderPage, siteMap }: Render, build: Build): Promise<{ pages: PublicPage[]; files: Map<string, string> }> => {
  const { code: styles } = await transformWithEsbuild(pageStyles(build.asset), 'pages.css', { loader: 'css', minify: true });
  const pages = allPages(readData);
  const files = new Map([
    ...pages.map((page): [string, string] => [`${page.path}.html`, renderPage(page, pages, styles.trim(), build)]),
    ['sitemap.xml', siteMap(pages)],
  ]);
  return { pages, files };
};

/** The same, with no server running: the pages are part of the app's source (TSX, stylesheets), so Vite reads them. */
export const buildPages = async (build: Build): ReturnType<typeof drawPages> => {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return await drawPages(await load(server), build);
  } finally {
    await server.close();
  }
};

export const publicPages = (stage: string | undefined, commit: string | undefined): Plugin => ({
  name: 'geofusion-public-pages',
  // Development: the pages at the addresses they have on the site.
  configureServer: (server) => {
    server.middlewares.use((request, response, next) => {
      const name = (request.url ?? '').split(/[?#]/)[0].slice(1);
      if (!/^[\w-]+(\.xml)?$/.test(name)) return next();
      load(server)
        .then((render) => drawPages(render, { asset: (url) => url, tags: [] }))
        .then(({ files }) => {
          const file = files.get(name) ?? files.get(`${name}.html`);
          if (file === undefined) return next();
          response.setHeader('Content-Type', name.endsWith('.xml') ? 'application/xml' : 'text/html; charset=utf-8');
          response.end(file);
        })
        .catch(next);
    });
  },
  // The build: after the app's own files have their final names, which the pages' fonts and logo use.
  generateBundle: {
    order: 'post',
    async handler(_options, bundle) {
      const built = new Map(
        Object.values(bundle).flatMap((file) =>
          file.type === 'asset' ? file.originalFileNames.map((name): [string, string] => [path.basename(name), `/${file.fileName}`]) : [],
        ),
      );
      const asset = (url: string): string => {
        const address = built.get(path.basename(url));
        if (!address) throw new Error(`The public pages use ${url}, which the build doesn't have`);
        return address;
      };
      const { files } = await buildPages({ asset, tags: stageMetaTags(stage, commit) });
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
  },
});
