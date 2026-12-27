import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { publicPages } from './scripts/pages.ts';
import { indexMetaTags, parseStage, stageHeaders } from './scripts/stage.ts';

const stub = (file: string): string => fileURLToPath(new URL(`./src/surfaces/stubs/${file}`, import.meta.url));

/**
 * Preloads the Latin subsets of the two self-hosted fonts, so they arrive with the CSS and the first
 * render already uses them (otherwise the font swap shifts the layout: Lighthouse CLS 0.099).
 */
const preloadFonts = (): Plugin => ({
  name: 'geofusion-preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, ctx) =>
      Object.keys(ctx.bundle ?? {})
        .filter((file) => /source-(serif-4|sans-3)-latin-wght-normal-.*\.woff2$/.test(file))
        .map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' },
          injectTo: 'head' as const,
        })),
  },
});

/**
 * Staging and PR-preview builds (VITE_STAGE=staging | preview): index.html gets a robots noindex meta tag
 * and the commit (VITE_COMMIT), and dist/_headers gets `X-Robots-Tag: noindex` for every path. The live
 * build (no VITE_STAGE) is left as it was, except that index.html names the commit when the deploy gives one.
 */
const stageBuild = (stage: string | undefined, commit: string | undefined): Plugin => {
  let outDir = 'dist';
  return {
    name: 'geofusion-stage',
    apply: 'build',
    configResolved: (config) => {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: () =>
      indexMetaTags(stage, commit).map((attrs) => ({ tag: 'meta', attrs, injectTo: 'head' as const })),
    // After the public folder has been copied into the output.
    closeBundle: () => {
      if (!parseStage(stage)) return;
      const file = path.join(outDir, '_headers');
      fs.writeFileSync(file, stageHeaders(fs.readFileSync(file, 'utf8'), stage));
    },
  };
};

/**
 * The service worker's mode (src/app/serviceWorker.ts): 'kill' or 'off' when VITE_SW asks for it; otherwise 'on'
 * for builds, except PR previews. Development never has one (the plugin only acts on builds).
 */
const serviceWorkerMode = (stage: string | undefined, value: string | undefined): 'on' | 'off' | 'kill' =>
  value === 'kill' ? 'kill' : value === 'off' || stage === 'preview' ? 'off' : 'on';

/** VITE_SW=kill: ships scripts/sw/kill-switch.js as dist/sw.js, which removes the worker from every device. */
const killSwitch = (mode: string): Plugin => {
  let outDir = 'dist';
  return {
    name: 'geofusion-sw-kill-switch',
    apply: 'build',
    configResolved: (config) => {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: () => {
      if (mode === 'kill') fs.copyFileSync(new URL('./scripts/sw/kill-switch.js', import.meta.url), path.join(outDir, 'sw.js'));
    },
  };
};

/**
 * The offline copy (docs/OFFLINE-PLAN.md, PR 2). Precaches everything a player can open: every screen's code,
 * the fonts and images, and both scopes' simplified data (about 2.8 MB compressed). Not the full-resolution
 * registries (16 MB, never loaded in production) or the social preview image. /api/* is never touched.
 * A new version waits (no skipWaiting, no clientsClaim) until every EarthQuiz tab is closed or src/app/appUpdate.ts
 * lets it take over: never mid-round.
 */
const offlineCopy = (mode: string) =>
  VitePWA({
    disable: mode !== 'on',
    strategies: 'generateSW',
    filename: 'sw.js',
    registerType: 'prompt', // the new version waits; src/app/appUpdate.ts offers Update and tells it when to take over
    injectRegister: false, // src/app/serviceWorker.ts registers it
    manifest: false, // public/manifest.webmanifest
    workbox: {
      // index.html is the app. Every other page (404.html, the public pages of scripts/pages.ts) is left to the network.
      globPatterns: ['index.html', '**/*.{js,css,woff2,webp,png,json,webmanifest}'],
      // data/outlines.json has every file of data/outlines/ in it.
      globIgnores: ['data/country-registry.json', 'data/prc-province-registry.json', 'data/outlines/*.json', 'og-image.png', '_routes.json'],
      // The world registry is 1.4 MB uncompressed; Workbox's default limit is 2 MB.
      maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      // Hashed names never change, so they need no revision.
      dontCacheBustURLsMatching: /^assets\//,
      navigateFallback: 'index.html',
      // The app is at / alone (its screens are #/ addresses). Any other address is something else: the API, a public
      // page, a file written for crawlers (robots.txt, sitemap.xml, llms.txt) or a mistake. With the offline copy in
      // the browser, each would otherwise open as Home.
      navigateFallbackAllowlist: [/^\/(?:index\.html)?(?:\?.*)?$/],
      cleanupOutdatedCaches: true,
      inlineWorkboxRuntime: true, // one file, sw.js, which public/_headers keeps uncached
      skipWaiting: false,
      clientsClaim: false,
      sourcemap: false,
    },
  });

/** The app version for the beta's records of play: package version and short commit, e.g. "0.1.0+1a2b3c4". */
const appVersion = (commit: string | undefined): string => {
  const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let sha = commit ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      // not a git checkout: the version alone
    }
  }
  return /^[0-9a-f]{7,40}$/.test(sha) ? `${version}+${sha.slice(0, 7)}` : version;
};

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const stage = parseStage(env.VITE_STAGE);
  const sw = command === 'serve' ? 'off' : serviceWorkerMode(stage, env.VITE_SW);
  return {
    plugins: [preloadFonts(), stageBuild(stage, env.VITE_COMMIT), publicPages(stage, env.VITE_COMMIT), offlineCopy(sw), killSwitch(sw)],
    // Fixed at build time, so the live bundle has no staging badge code or text (src/app/stage.ts).
    define: {
      'import.meta.env.VITE_STAGE': JSON.stringify(stage ?? ''),
      // The beta switch (src/beta/switch.ts): 'off' only when asked for (the live deploy, until BETA_LIVE).
      'import.meta.env.VITE_BETA': JSON.stringify(env.VITE_BETA === 'off' ? 'off' : 'on'),
      'import.meta.env.VITE_SW': JSON.stringify(sw),
      __APP_VERSION__: JSON.stringify(appVersion(env.VITE_COMMIT)),
      'import.meta.env.VITE_PR_NUMBER': JSON.stringify(stage === 'preview' && /^\d+$/.test(env.VITE_PR_NUMBER ?? '') ? env.VITE_PR_NUMBER : ''),
    },
    server: {
      port: 5173,
    },
    resolve: {
      // The globe libraries import three's WebGPU/TSL builds for features we don't use (heatmap
      // compute, WebGPU renderer) and H3 for hexagon layers. Aliasing them away keeps ~300 kB gzip out of
      // the globe chunk. Each stub throws if the feature is ever used.
      alias: [
        { find: /^three\/webgpu$/, replacement: stub('three-webgpu.ts') },
        { find: /^three\/tsl$/, replacement: stub('three-tsl.ts') },
        // Hexagon layers only (unused); ~200 kB minified.
        { find: /^h3-js$/, replacement: stub('h3-js.ts') },
      ],
    },
    build: {
      // The lazy globe chunk is large by nature (three.js); it never blocks first paint.
      // Don't force three.js into a named manualChunk: Rollup then moves shared modules (React) into it
      // and the main bundle imports the whole globe chunk eagerly.
      chunkSizeWarningLimit: 1200,
      // A screen's own file is fetched by its import() only, not also by a <link rel="modulepreload">
      // (its shared files still are). Safari keeps a preloaded file across a reload even when it failed,
      // so the reload after a missing file (B1) would hit the same failure again.
      modulePreload: {
        resolveDependencies: (filename, deps) => deps.filter((dep) => dep !== filename),
      },
    },
  };
});
