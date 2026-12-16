// Decides between the 3D globe and the flat map. The globe is only offered where it helps and the
// device can run it; everything it does, the flat map does too, with the same scores.
import { GeoScope } from '../types';
import { loadWorldLand } from './landLoader';
import { FallbackReason } from './types';

export type SurfaceKind = 'globe' | 'map2d';

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** A finger, not a mouse, is what points here. */
export const usesCoarsePointer = (): boolean => Boolean(window.matchMedia?.('(pointer: coarse)').matches);

let webglCache: boolean | null = null;
export const hasWebGL = (): boolean => {
  if (webglCache !== null) return webglCache;
  try {
    const canvas = document.createElement('canvas');
    webglCache = Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    webglCache = false;
  }
  return webglCache;
};

/** Two cores or less, 2 GB or less, or Data Saver on. */
export const isLowPower = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2 || Boolean(nav.connection?.saveData);
};

/** Set once the globe proves too slow or fails here, so later questions go straight to the flat map. */
let globeUnfitThisSession: FallbackReason | null = null;
export const markGlobeUnfit = (reason: FallbackReason): void => {
  if (reason === 'slow' || reason === 'error') globeUnfitThisSession = reason;
};
export const clearGlobeUnfit = (): void => {
  globeUnfitThisSession = null;
};

/**
 * Globe only for the World scope (China reads better on its Albers map at province scale).
 * Returns why not, so the screen can say so.
 */
export const chooseSurface = (scope: GeoScope, preference: 'auto' | 'flat' = 'auto'): { kind: SurfaceKind; reason?: FallbackReason } => {
  if (scope !== 'world') return { kind: 'map2d' };
  if (preference === 'flat') return { kind: 'map2d', reason: 'user' };
  if (globeUnfitThisSession) return { kind: 'map2d', reason: globeUnfitThisSession };
  if (prefersReducedMotion()) return { kind: 'map2d', reason: 'reduced-motion' };
  if (!hasWebGL()) return { kind: 'map2d', reason: 'no-webgl' };
  if (isLowPower()) return { kind: 'map2d', reason: 'low-power' };
  return { kind: 'globe' };
};

/**
 * Starts downloading the globe chunk early (idle time), and building the land in its worker, so the
 * first location question doesn't wait.
 */
let preload: Promise<unknown> | null = null;
export const preloadGlobe = (): Promise<unknown> => {
  preload ??= Promise.all([import('./Globe3D'), loadWorldLand().catch(() => undefined)]);
  return preload;
};
