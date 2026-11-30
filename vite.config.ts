import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const stub = (file: string): string => fileURLToPath(new URL(`./src/surfaces/stubs/${file}`, import.meta.url));

export default defineConfig({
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
    chunkSizeWarningLimit: 1200,
  },
});
