// Build-time stand-in for 'three/webgpu' (aliased in vite.config.ts).
//
// three-globe and three-render-objects import the WebGPU build only for the heatmap layer's GPU
// compute and an opt-in WebGPU renderer. Geofusion uses neither (WebGL renderer, no heatmaps), and
// bundling them added ~1 MB minified (~250 kB gzip) to the globe chunk. If a future feature needs
// them, remove the alias; until then, using them fails loudly instead of silently.
const unavailable = (name: string) =>
  class {
    constructor() {
      throw new Error(`${name} is not bundled in Geofusion (see src/surfaces/stubs/three-webgpu.ts)`);
    }
  };

export const WebGPURenderer = unavailable('WebGPURenderer');
export const StorageInstancedBufferAttribute = unavailable('StorageInstancedBufferAttribute');
