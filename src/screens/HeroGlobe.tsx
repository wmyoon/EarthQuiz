// The home-screen globe. First paint is a static SVG globe drawn from the coarse globe set (no
// three.js); where the device can run it, a slowly rotating 3D globe replaces it once loaded.
// Decorative: it shows no answers and takes no input, so it is hidden from screen readers.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { orthographic } from '../lib/projection';
import { loadSettings } from '../store/progress';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import { Point, RegionGeometry } from '../types';

/** A marked place on the hero globe (yesterday's Daily location answer). */
export type HeroRing = { point: Point; label: string };

const HeroGlobe3D = lazy(() => import('./HeroGlobe3D'));

let shapesPromise: Promise<GlobeShapes> | null = null;
export const heroShapes = (): Promise<GlobeShapes> => (shapesPromise ??= loadGlobe('world'));

const SIZE = 320;
const R = SIZE / 2 - 8;

/** SVG path for one geometry on the visible hemisphere; far-side rings are dropped. */
const orthoPath = (geometry: RegionGeometry, project: ReturnType<typeof orthographic>): string => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  let d = '';
  for (const ring of polygons.flat()) {
    const points = ring.map(([lng, lat]) => project(lng, lat));
    if (!points.some(([, , visible]) => visible)) continue;
    let lastX = NaN;
    let lastY = NaN;
    let part = '';
    for (const [x0, y0, visible] of points) {
      // Points just over the horizon are pulled onto the rim, so a ring crossing it stays closed.
      const n = visible ? 1 : Math.hypot(x0, y0) || 1;
      const x = SIZE / 2 + (R * x0) / n;
      const y = SIZE / 2 - (R * y0) / n;
      if (Math.abs(x - lastX) < 0.7 && Math.abs(y - lastY) < 0.7) continue;
      part += `${part ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      lastX = x;
      lastY = y;
    }
    d += `${part}Z`;
  }
  return d;
};

const StaticGlobe = ({ shapes, centre, ring }: { shapes: GlobeShapes | null; centre: [number, number]; ring: HeroRing | null }) => {
  const paths = useMemo(() => {
    if (!shapes) return null;
    const project = orthographic(centre[0], centre[1]);
    return {
      land: [...shapes.units.values()].map((g) => orthoPath(g, project)).join(''),
      context: shapes.contextLand.map((c) => orthoPath(c.geometry, project)).join(''),
    };
  }, [shapes, centre]);
  const ringXY = useMemo(() => {
    if (!ring) return null;
    const [x, y, visible] = orthographic(centre[0], centre[1])(ring.point.lng, ring.point.lat);
    return visible ? { x: SIZE / 2 + R * x, y: SIZE / 2 - R * y } : null;
  }, [ring, centre]);
  return (
    <svg className="hero-globe-svg" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="hero-atmosphere">
          <stop offset="88%" stopColor="var(--color-atmosphere)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--color-atmosphere)" stopOpacity="0" />
        </radialGradient>
        <clipPath id="hero-disc">
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} />
        </clipPath>
      </defs>
      <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2} fill="url(#hero-atmosphere)" />
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} className="hero-ocean" />
      {paths ? (
        <g clipPath="url(#hero-disc)">
          <path d={paths.context} className="hero-context" />
          <path d={paths.land} className="hero-land" />
        </g>
      ) : null}
      {ringXY ? (
        <g className="hero-ring">
          <circle cx={ringXY.x} cy={ringXY.y} r={4} className="hero-ring-core" />
          <circle cx={ringXY.x} cy={ringXY.y} r={4} className="hero-ring-pulse" />
        </g>
      ) : null}
    </svg>
  );
};

export const HeroGlobe = ({ centre, ring = null }: { centre: [number, number]; ring?: HeroRing | null }) => {
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed3d, setFailed3d] = useState(false);
  const animated = useMemo(
    () => !prefersReducedMotion() && hasWebGL() && !isLowPower() && loadSettings().surface !== 'flat',
    [],
  );

  useEffect(() => {
    let alive = true;
    heroShapes()
      .then((loaded) => alive && setShapes(loaded))
      .catch(() => undefined); // the ocean disc alone is an acceptable fallback
    return () => {
      alive = false;
    };
  }, []);

  const still = <StaticGlobe shapes={shapes} centre={centre} ring={ring} />;
  return (
    <div className="hero-globe" aria-hidden="true">
      {animated && shapes && !failed3d ? (
        <Suspense fallback={still}>
          <HeroGlobe3D shapes={shapes} centre={centre} ring={ring} size={SIZE} onError={() => setFailed3d(true)} />
        </Suspense>
      ) : (
        still
      )}
    </div>
  );
};
