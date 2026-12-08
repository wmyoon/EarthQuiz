// The world's land for the 3D globes, built once per page load in a worker (landWorker.ts). Free of
// three.js, so screens can start it before the globe chunk arrives. If workers fail, it builds here.
import { loadGlobe, loadGlobeText } from '../data/globe';
import type { LandBuffers, LandMessage } from './landBuild';

/** Curvature resolution (degrees) for every globe, so they all share one build. */
export const LAND_RESOLUTION = 4;

let pending: Promise<LandBuffers> | null = null;

const buildHere = async (): Promise<LandBuffers> => {
  const [{ buildLandBuffers, landParts }, shapes] = await Promise.all([import('./landBuild'), loadGlobe('world')]);
  return buildLandBuffers(landParts(shapes), LAND_RESOLUTION);
};

// The worker gets the file text from the page's own download, so world-globe.json is fetched once.
const buildInWorker = (text: string): Promise<LandBuffers> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./landWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ ok: boolean; message?: LandMessage; error?: string }>) => {
      worker.terminate();
      if (!event.data.ok || !event.data.message) {
        reject(new Error(event.data.error));
        return;
      }
      const m = event.data.message;
      resolve({ ...m, ranges: new Map(m.ranges), contextIds: new Set(m.contextIds) });
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.postMessage({ resolution: LAND_RESOLUTION, text });
  });

export const loadWorldLand = (): Promise<LandBuffers> => {
  pending ??= (typeof Worker === 'undefined' ? buildHere() : loadGlobeText('world').then(buildInWorker).catch(buildHere)).catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
};
