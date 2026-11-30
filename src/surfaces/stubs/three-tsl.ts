// Build-time stand-in for 'three/tsl' (aliased in vite.config.ts). three-globe reads TSL only inside
// its heatmap compute function, which Geofusion never calls. See ./three-webgpu.ts.
export {};
