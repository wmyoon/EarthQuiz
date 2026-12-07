// three-conic-polygon-geometry reads `window.THREE` when it loads; a worker has no `window`.
// Imported first by landWorker.ts, so it runs before that library.
const scope = globalThis as { window?: unknown };
scope.window ??= globalThis;
export {};
