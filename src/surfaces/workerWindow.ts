// three-conic-polygon-geometry reads `window.THREE` when it loads; a worker has no `window`.
// Imported first by landWorker.ts, from when that library filled the land; landBuild.ts now does it without.
const scope = globalThis as { window?: unknown };
scope.window ??= globalThis;
export {};
