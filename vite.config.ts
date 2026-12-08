import { fileURLToPath } from 'node:url';
import { defineConfig, Plugin } from 'vite';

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

export default defineConfig({
  plugins: [preloadFonts()],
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
});
