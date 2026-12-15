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

/** The pages, and what draws each file to serve: europe.html, world/france.html and so on, and sitemap.xml. */
const planPages = async ({ allPages, pageStyles, renderPage, siteMap }: Render, build: Build): Promise<{ pages: PublicPage[]; drawers: Map<string, () => string> }> => {
  const { code: styles } = await transformWithEsbuild(pageStyles(build.asset), 'pages.css', { loader: 'css', minify: true });
  const pages = allPages(readData);
  const drawers = new Map<string, () => string>([
    ...pages.map((page): [string, () => string] => [`${page.path}.html`, () => renderPage(page, pages, styles.trim(), build)]),
    ['sitemap.xml', () => siteMap(pages)],
  ]);
  return { pages, drawers };
};

/**
 * The files, drawn with no server running: the pages are part of the app's source (TSX, stylesheets), so Vite reads them.
 * `only` draws just the ones named, for tests.
 */
export const buildPages = async (build: Build, only?: string[]): Promise<{ pages: PublicPage[]; files: Map<string, string> }> => {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { pages, drawers } = await planPages(await load(server), build);
    const wanted = [...drawers].filter(([name]) => !only || only.includes(name));
    return { pages, files: new Map(wanted.map(([name, draw]) => [name, draw()])) };
  } finally {
    await server.close();
  }
};

export const publicPages = (stage: string | undefined, commit: string | undefined): Plugin => ({
  name: 'geofusion-public-pages',
  // Development: the pages at the addresses they have on the site, each drawn when it's asked for.
  configureServer: (server) => {
    server.middlewares.use((request, response, next) => {
      const name = (request.url ?? '').split(/[?#]/)[0].slice(1);
      if (!/^[\w-]+(\/[\w-]+|\.xml)?$/.test(name)) return next();
      load(server)
        .then((render) => planPages(render, { asset: (url) => url, tags: [] }))
        .then(({ drawers }) => {
          const draw = drawers.get(name) ?? drawers.get(`${name}.html`);
          if (!draw) return next();
          response.setHeader('Content-Type', name.endsWith('.xml') ? 'application/xml' : 'text/html; charset=utf-8');
          response.end(draw());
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
