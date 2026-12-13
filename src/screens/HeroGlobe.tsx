// The Play screen's globe (Phase 3c, WM #2: the globe is the main way to choose). First paint is a
// static SVG globe drawn from the coarse globe set (no three.js); where the device can run it, a slowly
// rotating 3D globe replaces it once loaded.
//
// A tap on land picks that place's region (`onPick` gets the point; the screen decides what it means).
// The globe is a shortcut only: the region buttons beside it do the same, so it stays hidden from
// screen readers and takes no keyboard focus, and nothing needs dragging (WCAG 2.5.7).
import { lazy, RefObject, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { orthographic, orthographicInvert } from '../lib/projection';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand } from '../surfaces/landLoader';
import { Point, RegionGeometry } from '../types';

/** A marked place on the hero globe (yesterday's Daily answer, or the chosen region's centre in China). */
export type HeroRing = { point: Point; label: string };

const HeroGlobe3D = lazy(() => import('./HeroGlobe3D'));

// loadGlobe keeps one download per scope and forgets a failed one, so a retry can work (audit C-08, 13 Dec 2026).
export const heroShapes = (): Promise<GlobeShapes> => loadGlobe('world');

const SIZE = 320;
const R = SIZE / 2 - 8;
/** Movement (px) past which a press is a drag, not a tap. */
const TAP_SLOP = 8;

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

type GlobeProps = {
  centre: [number, number];
  ring: HeroRing | null;
  /** Places drawn in the highlight colour (the chosen World region). */
  highlight: ReadonlySet<string>;
  /** A region is chosen: the 3D globe holds still on it. */
  chosen?: boolean;
  onPick?: (point: Point) => void;
};

const StaticGlobe = ({ shapes, centre, ring, highlight, onPick }: GlobeProps & { shapes: GlobeShapes | null }) => {
  const paths = useMemo(() => {
    if (!shapes) return null;
    const project = orthographic(centre[0], centre[1]);
    let land = '';
    let lit = '';
    for (const [id, g] of shapes.units) {
      if (highlight.has(id)) lit += orthoPath(g, project);
      else land += orthoPath(g, project);
    }
    return { land, lit, context: shapes.contextLand.map((c) => orthoPath(c.geometry, project)).join('') };
  }, [shapes, centre, highlight]);
  const ringXY = useMemo(() => {
    if (!ring) return null;
    const [x, y, visible] = orthographic(centre[0], centre[1])(ring.point.lng, ring.point.lat);
    return visible ? { x: SIZE / 2 + R * x, y: SIZE / 2 - R * y } : null;
  }, [ring, centre]);
  const down = useRef<{ x: number; y: number } | null>(null);

  return (
    <svg
      className="hero-globe-svg"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
      focusable="false"
      onPointerDown={(event) => {
        down.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const start = down.current;
        down.current = null;
        if (!onPick || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP) return;
        const box = event.currentTarget.getBoundingClientRect();
        const sx = ((event.clientX - box.left) / box.width) * SIZE;
        const sy = ((event.clientY - box.top) / box.height) * SIZE;
        const hit = orthographicInvert(centre[0], centre[1])((sx - SIZE / 2) / R, (SIZE / 2 - sy) / R);
        if (hit) onPick({ lng: hit[0], lat: hit[1] });
      }}
    >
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
          <path d={paths.lit} className="hero-land hero-lit" />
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

/** The stage's side in px: the globe fills the space the screen leaves it (Phase 4: Home never scrolls). */
const useStageSize = (ref: RefObject<HTMLDivElement | null>): number => {
  const [size, setSize] = useState(240);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => {
      setSize(Math.round(Math.max(100, Math.min(el.clientWidth, el.clientHeight, 400))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);
  return size;
};

const NO_HIGHLIGHT: ReadonlySet<string> = new Set();

export const HeroGlobe = ({ centre, ring = null, highlight = NO_HIGHLIGHT, chosen = false, onPick }: Partial<GlobeProps> & { centre: [number, number] }) => {
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed3d, setFailed3d] = useState(false);
  const [land, setLand] = useState<LandBuffers | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const size = useStageSize(stage);
  const animated = useMemo(
    // Not a game's flat-map choice (WM, 9 Dec 2026: one game's settings never change another screen).
    () => !prefersReducedMotion() && hasWebGL() && !isLowPower(),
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
  // The 3D globe's land is built in a worker; the drawn globe stays until it is ready.
  useEffect(() => {
    if (!animated) return undefined;
    let alive = true;
    loadWorldLand()
      .then((built) => alive && setLand(built))
      .catch(() => alive && setFailed3d(true));
    return () => {
      alive = false;
    };
  }, [animated]);

  const still = <StaticGlobe shapes={shapes} centre={centre} ring={ring} highlight={highlight} onPick={onPick} />;
  return (
    <div className="hero-globe" aria-hidden="true" ref={stage}>
      <div className="hero-globe-box" style={{ width: size, height: size }}>
        {animated && shapes && land && !failed3d ? (
          <Suspense fallback={still}>
            <HeroGlobe3D land={land} centre={centre} ring={ring} highlight={highlight} chosen={chosen} onPick={onPick} size={size} onError={() => setFailed3d(true)} />
          </Suspense>
        ) : (
          still
        )}
      </div>
    </div>
  );
};
