// The world's land for the 3D globes, built once per page load in a worker (landWorker.ts). Free of
// three.js, so screens can start it before the globe chunk arrives. If workers fail, it builds here.
//
// The globe you answer on gets a second, sharper build once it is on screen. The first comes from the small globe
// file, true to 18 km, so it is there quickly; the second from the shapes answers are scored against, true to 2.5 km,
// so the coast you see is the coast you are scored on.
import { GlobeShapes, loadGlobe, loadGlobeText } from '../data/globe';
import { loadRegistry } from '../lib/registry';
import type { LandBuffers, LandMessage, PackedShapes } from './landBuild';

/** Curvature resolution (degrees) for every globe, so they all share one build. */
export const LAND_RESOLUTION = 4;

/** Land ready to draw, and the shapes it was built from. */
export type WorldLand = { shapes: GlobeShapes; buffers: LandBuffers };
/** What the worker builds from: the globe file's text, or shapes packed for the trip. */
export type LandJob = { text: string } | { packed: PackedShapes };

let pending: Promise<LandBuffers> | null = null;

const buildHere = async (): Promise<LandBuffers> => {
  const [{ buildLandBuffers, landParts }, shapes] = await Promise.all([import('./landBuild'), loadGlobe('world')]);
  return buildLandBuffers(landParts(shapes), LAND_RESOLUTION);
};

const buildInWorker = (job: LandJob): Promise<LandBuffers> =>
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
    worker.postMessage({ ...job, resolution: LAND_RESOLUTION }, 'packed' in job ? [job.packed.numbers.buffer] : []);
  });

export const loadWorldLand = (): Promise<LandBuffers> => {
  // The worker gets the file text from the page's own download, so world-globe.json is fetched once.
  pending ??= (typeof Worker === 'undefined' ? buildHere() : loadGlobeText('world').then((text) => buildInWorker({ text })).catch(buildHere)).catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
};

let sharper: WorldLand | null = null;
let sharpening: Promise<WorldLand | null> | null = null;

/** The land a question's globe starts with: the sharper build if there is one by now, or else the first. */
export const loadQuestionLand = async (): Promise<WorldLand> => {
  if (sharper) return sharper;
  const [shapes, buffers] = await Promise.all([loadGlobe('world'), loadWorldLand()]);
  return { shapes, buffers };
};

/**
 * The sharper build, made once per page load and kept for later questions. The round has already loaded both files it
 * uses. Null if it can't be made, and the first land stays; without workers it isn't tried, as it would hold up the page.
 */
export const sharpenLand = (): Promise<WorldLand | null> => {
  const build = async (): Promise<WorldLand | null> => {
    if (typeof Worker === 'undefined') return null;
    const [{ packShapes, scoringShapes }, registry, globe] = await Promise.all([import('./landBuild'), loadRegistry('world'), loadGlobe('world')]);
    const shapes = scoringShapes(registry, globe);
    sharper = { shapes, buffers: await buildInWorker({ packed: packShapes(shapes) }) };
    return sharper;
  };
  sharpening ??= build().catch(() => null);
  return sharpening;
};
