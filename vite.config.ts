import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, Plugin } from 'vite';
import { parseStage, stageHeaders, stageMetaTags } from './scripts/stage.ts';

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
 * build (no VITE_STAGE) is left exactly as it was.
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
      stageMetaTags(stage, commit).map((attrs) => ({ tag: 'meta', attrs, injectTo: 'head' as const })),
    // After the public folder has been copied into the output.
    closeBundle: () => {
      if (!parseStage(stage)) return;
      const file = path.join(outDir, '_headers');
      fs.writeFileSync(file, stageHeaders(fs.readFileSync(file, 'utf8'), stage));
    },
  };
};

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

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const stage = parseStage(env.VITE_STAGE);
  return {
    plugins: [preloadFonts(), stageBuild(stage, env.VITE_COMMIT)],
    // Fixed at build time, so the live bundle has no staging badge code or text (src/app/stage.ts).
    define: {
      'import.meta.env.VITE_STAGE': JSON.stringify(stage ?? ''),
      // The beta switch (src/beta/switch.ts): 'off' only when asked for (the live deploy, until BETA_LIVE).
      'import.meta.env.VITE_BETA': JSON.stringify(env.VITE_BETA === 'off' ? 'off' : 'on'),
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
