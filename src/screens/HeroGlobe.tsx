// The Play screen's globe (Phase 3c, WM #2: the globe is the main way to choose). First paint is a
// static SVG globe drawn from the coarse globe set (no three.js); where the device can run it, a slowly
// rotating 3D globe replaces it. The 3D globe is only fetched once the page is idle after the still
// has painted, or at the first touch on the globe, whichever comes first (Trial A). Where it will
// follow, the still is drawn as the 3D globe's first frame looks (heroPerspective.ts), and it stays on
// top until the 3D globe has drawn, so the swap doesn't jump.
//
// A tap on land picks that place's region (`onPick` gets the point; the screen decides what it means).
// The globe is a shortcut only: the region buttons beside it do the same, so it stays hidden from
// screen readers and takes no keyboard focus, and nothing needs dragging (WCAG 2.5.7).
import { lazy, RefObject, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { orthographic, orthographicInvert } from '../lib/projection';
import { loadSettings } from '../store/progress';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand } from '../surfaces/landLoader';
import { token } from '../ui/theme';
import { Point, RegionGeometry } from '../types';
import { halo, HALO, oceanBands, perspective, perspectiveInvert, Project, RIM, VIEW } from './heroPerspective';

/** A marked place on the hero globe (yesterday's Daily answer, or the chosen region's centre in China). */
export type HeroRing = { point: Point; label: string };

const loadHeroGlobe3D = () => import('./HeroGlobe3D');
const HeroGlobe3D = lazy(loadHeroGlobe3D);

let shapesPromise: Promise<GlobeShapes> | null = null;
export const heroShapes = (): Promise<GlobeShapes> => (shapesPromise ??= loadGlobe('world'));

const SIZE = VIEW;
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

/** SVG path for one geometry as the 3D camera sees it (points out of sight are already on the rim). */
const perspectivePath = (geometry: RegionGeometry, project: Project): string => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  let d = '';
  for (const ring of polygons.flat()) {
    const points = ring.map(([lng, lat]) => project(lng, lat));
    if (!points.some(([, , visible]) => visible)) continue;
    let lastX = NaN;
    let lastY = NaN;
    let part = '';
    for (const [x, y] of points) {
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

/**
 * The drawn globe. `asIn3d`: drawn as the 3D globe's first frame (its camera, lit ocean and glow), for
 * when the 3D globe follows; otherwise the flat-shaded globe seen from far away, as before.
 */
const StaticGlobe = ({ shapes, centre, ring, highlight, onPick, asIn3d }: GlobeProps & { shapes: GlobeShapes | null; asIn3d: boolean }) => {
  const paths = useMemo(() => {
    if (!shapes) return null;
    const draw = asIn3d
      ? ((p: Project) => (g: RegionGeometry) => perspectivePath(g, p))(perspective(centre[0], centre[1]))
      : ((p: ReturnType<typeof orthographic>) => (g: RegionGeometry) => orthoPath(g, p))(orthographic(centre[0], centre[1]));
    let land = '';
    let lit = '';
    for (const [id, g] of shapes.units) {
      if (highlight.has(id)) lit += draw(g);
      else land += draw(g);
    }
    return { land, lit, context: shapes.contextLand.map((c) => draw(c.geometry)).join('') };
  }, [shapes, centre, highlight, asIn3d]);
  const ringXY = useMemo(() => {
    if (!ring) return null;
    if (asIn3d) {
      const [x, y, visible] = perspective(centre[0], centre[1])(ring.point.lng, ring.point.lat, 1);
      return visible ? { x, y } : null;
    }
    const [x, y, visible] = orthographic(centre[0], centre[1])(ring.point.lng, ring.point.lat);
    return visible ? { x: SIZE / 2 + R * x, y: SIZE / 2 - R * y } : null;
  }, [ring, centre, asIn3d]);
  const lit3d = useMemo(() => {
    if (!asIn3d) return null;
    return { bands: oceanBands(centre[0], centre[1], token('--color-ocean', '#1d2b3a')), glow: halo(token('--color-atmosphere', '#f6c9a8')) };
  }, [asIn3d, centre]);
  const down = useRef<{ x: number; y: number } | null>(null);

  return (
    <svg
      className={asIn3d ? 'hero-globe-svg as-3d' : 'hero-globe-svg'}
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
        const hit = asIn3d ? perspectiveInvert(centre[0], centre[1])(sx, sy) : orthographicInvert(centre[0], centre[1])((sx - SIZE / 2) / R, (SIZE / 2 - sy) / R);
        if (hit) onPick({ lng: hit[0], lat: hit[1] });
      }}
    >
      {lit3d ? (
        <>
          <defs>
            <radialGradient id="hero-glow" gradientUnits="userSpaceOnUse" cx={SIZE / 2} cy={SIZE / 2} r={HALO}>
              {lit3d.glow.stops.map(([offset, opacity]) => (
                <stop key={offset} offset={offset} stopColor={lit3d.glow.colour} stopOpacity={opacity} />
              ))}
            </radialGradient>
            <clipPath id="hero-disc">
              <circle cx={SIZE / 2} cy={SIZE / 2} r={RIM} />
            </clipPath>
          </defs>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={HALO} fill="url(#hero-glow)" />
          <g clipPath="url(#hero-disc)">
            {lit3d.bands.map((band, i) => (
              <path key={i} d={band.d} fill={band.fill} />
            ))}
          </g>
        </>
      ) : (
        <>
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
        </>
      )}
      {paths ? (
        <g clipPath="url(#hero-disc)">
          {asIn3d ? null : <path d={paths.context} className="hero-context" />}
          <path d={paths.land} className="hero-land" />
          <path d={paths.lit} className="hero-land hero-lit" />
          {/* The 3D globe draws the other land last (e.g. Somaliland over Somalia), so the still does too. */}
          {asIn3d ? <path d={paths.context} className="hero-context" /> : null}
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
  const [drawn, setDrawn] = useState(false);
  const [failed3d, setFailed3d] = useState(false);
  const [land, setLand] = useState<LandBuffers | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const size = useStageSize(stage);
  const animated = useMemo(
    () => !prefersReducedMotion() && hasWebGL() && !isLowPower() && loadSettings().surface !== 'flat',
    [],
  );

  useEffect(() => {
    let alive = true;
    heroShapes()
      .then((loaded) => alive && setShapes(loaded))
      .catch(() => undefined) // the ocean disc alone is an acceptable fallback
      .finally(() => alive && setDrawn(true));
    return () => {
      alive = false;
    };
  }, []);
  // The 3D globe waits until the still has painted and the page is idle (at most 2 s more), or until the
  // first touch on the globe, so it never competes with the first paint.
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!animated || !drawn || wanted) return undefined;
    let idle = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if ('requestIdleCallback' in window) idle = window.requestIdleCallback(() => setWanted(true), { timeout: 2000 });
        else timer = globalThis.setTimeout(() => setWanted(true), 1000);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (idle) window.cancelIdleCallback(idle);
      globalThis.clearTimeout(timer);
    };
  }, [animated, drawn, wanted]);
  // Then its code and its land (built in a worker) load side by side; the still stays until both are here
  // and the 3D globe has drawn.
  const [shown3d, setShown3d] = useState(false);
  useEffect(() => {
    if (!animated || !wanted) return undefined;
    let alive = true;
    Promise.all([loadWorldLand(), loadHeroGlobe3D()])
      .then(([built]) => alive && setLand(built))
      .catch(() => alive && setFailed3d(true));
    return () => {
      alive = false;
    };
  }, [animated, wanted]);

  const live = animated && land && !failed3d;
  return (
    <div className="hero-globe" aria-hidden="true" ref={stage} onPointerDown={animated && !wanted ? () => setWanted(true) : undefined}>
      <div className="hero-globe-box" style={{ width: size, height: size }}>
        {live ? (
          <Suspense fallback={null}>
            <HeroGlobe3D
              land={land}
              centre={centre}
              ring={ring}
              highlight={highlight}
              chosen={chosen}
              onPick={onPick}
              size={size}
              onError={() => setFailed3d(true)}
              onShown={() => setShown3d(true)}
            />
          </Suspense>
        ) : null}
        {live && shown3d ? null : (
          <div className="hero-globe-still">
            <StaticGlobe shapes={shapes} centre={centre} ring={ring} highlight={highlight} onPick={onPick} asIn3d={animated} />
          </div>
        )}
      </div>
    </div>
  );
};
