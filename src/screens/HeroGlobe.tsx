// The Play screen's globe (Phase 3c, WM #2: the globe is the main way to choose). First paint is a
// static SVG globe drawn from the coarse globe set (no three.js); where the device can run it, a slowly
// rotating 3D globe replaces it once loaded.
//
// A tap on land picks that place's region (`onPick` gets the point; the screen decides what it means).
// The globe is a shortcut only: the region buttons beside it do the same, so it stays hidden from
// screen readers and takes no keyboard focus, and nothing needs dragging (WCAG 2.5.7).
//
// On Home (`lit`) it is a picture and nothing else: lit as the Earth is at that moment, the half turned from the
// sun drawn as night, with a rim round it and its shadow under it (WM, 22 Dec 2026; board P15). Once today's Daily
// is played, the day's five places are marked on it, each in the colour of its answer's band (`places`; board P16).
import { lazy, RefObject, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { orthographic, orthographicInvert, orthographicPath } from '../lib/projection';
import { nightPath, subsolar } from '../lib/sun';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand } from '../surfaces/landLoader';
import { Point, RegionGeometry } from '../types';
import { untilReloaded } from '../ui/Recovery';
import type { PlaceMark } from './frontPlaces';

/** A marked place on the hero globe (yesterday's Daily answer, or the chosen region's centre in China). */
export type HeroRing = { point: Point; label: string };

const HeroGlobe3D = lazy(() => import('./HeroGlobe3D').then(untilReloaded));

// loadGlobe keeps one download per scope and forgets a failed one, so a retry can work (audit C-08, 13 Dec 2026).
export const heroShapes = (): Promise<GlobeShapes> => loadGlobe('world');

const SIZE = 320;
const R = SIZE / 2 - 8;
/** A marked place of the day: its mark's radius, as on board P16 (4.5% of the globe's). heroGlobeScene.ts has the same. */
const PLACE_R = R * 0.045;
/** The cross of an answer that won no medal: how far each arm reaches from the mark's middle, across and down. */
const PLACE_CROSS = +(PLACE_R * 0.36).toFixed(2);
/** Movement (px) past which a press is a drag, not a tap. */
const TAP_SLOP = 8;

/** SVG path for one geometry on the visible hemisphere; far-side rings are dropped, near-repeat points too. */
const orthoPath = (geometry: RegionGeometry, project: ReturnType<typeof orthographic>): string => orthographicPath(geometry, project, SIZE, R, 0.7);

type GlobeProps = {
  centre: [number, number];
  ring: HeroRing | null;
  /** Places drawn in the highlight colour (the chosen World region). */
  highlight: ReadonlySet<string>;
  /** A region is chosen: the 3D globe holds still on it. */
  chosen?: boolean;
  /** Home, after the Daily: the day's places, each marked where it is in the colour of its answer's band. */
  places?: readonly PlaceMark[] | null;
  onPick?: (point: Point) => void;
};

/** How often the sun is read again: it moves a quarter of a degree a minute. */
const SUN_EVERY_MS = 60_000;

/** The place the sun is over now, while `on`: read each minute, and when the tab comes back into view. */
const useSun = (on: boolean): Point | null => {
  const [sun, setSun] = useState<Point | null>(() => (on ? subsolar(new Date()) : null));
  useEffect(() => {
    if (!on) return undefined;
    const read = (): void => setSun(subsolar(new Date()));
    const timer = window.setInterval(read, SUN_EVERY_MS);
    document.addEventListener('visibilitychange', read);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [on]);
  return sun;
};

const StaticGlobe = ({ shapes, centre, ring, highlight, sun, places, onPick }: GlobeProps & { shapes: GlobeShapes | null; sun: Point | null }) => {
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
  // Drawn past the rim and cut to the disc, so the blur softens the line between day and night and not the rim.
  const night = useMemo(() => (sun ? nightPath(orthographic(centre[0], centre[1]), sun, SIZE, R, 1.25) : null), [sun, centre]);
  // Each mark lies on the globe, so it is seen more and more edge-on towards the rim: narrower along the line from
  // the middle of the picture by the cosine of how far round it is, as the 3D globe shows it.
  const marks = useMemo(() => {
    if (!places) return [];
    const project = orthographic(centre[0], centre[1]);
    return places.flatMap((place) => {
      const [x, y, visible] = project(place.lng, place.lat);
      if (!visible) return [];
      return [{ band: place.band, x: SIZE / 2 + R * x, y: SIZE / 2 - R * y, narrow: Math.sqrt(Math.max(0, 1 - x * x - y * y)), turn: (Math.atan2(-y, x) * 180) / Math.PI }];
    });
  }, [places, centre]);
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
        {/* Dusk: the line between day and night is soft. */}
        <filter id="hero-dusk" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      {/* The lit globe has a rim instead of the glow (.hero-rim). */}
      {night ? null : <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2} fill="url(#hero-atmosphere)" />}
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} className="hero-ocean" />
      {paths ? (
        <g clipPath="url(#hero-disc)">
          <path d={paths.context} className="hero-context" />
          <path d={paths.land} className="hero-land" />
          <path d={paths.lit} className="hero-land hero-lit" />
        </g>
      ) : null}
      {night ? (
        <g clipPath="url(#hero-disc)">
          <path d={night} className="hero-night" filter="url(#hero-dusk)" />
        </g>
      ) : null}
      {/* Over the night: a place is marked as clearly after dark as by day. */}
      {marks.length ? (
        <g clipPath="url(#hero-disc)">
          {marks.map((mark, i) => (
            <g key={i} transform={`translate(${mark.x.toFixed(1)} ${mark.y.toFixed(1)}) rotate(${mark.turn.toFixed(1)}) scale(${mark.narrow.toFixed(3)} 1)`}>
              <circle className={`hero-place ${mark.band}`} r={PLACE_R} />
              {/* An answer that won no medal has a cross, turned back upright: an empty mark alone is the brightest on the night side. */}
              {mark.band === 'miss' ? <path className="hero-place-cross" transform={`rotate(${(-mark.turn).toFixed(1)})`} d={`M${-PLACE_CROSS} ${-PLACE_CROSS}L${PLACE_CROSS} ${PLACE_CROSS}M${-PLACE_CROSS} ${PLACE_CROSS}L${PLACE_CROSS} ${-PLACE_CROSS}`} /> : null}
            </g>
          ))}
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

export const HeroGlobe = ({
  centre,
  ring = null,
  highlight = NO_HIGHLIGHT,
  chosen = false,
  lit = false,
  places = null,
  onPick,
}: Partial<GlobeProps> & { centre: [number, number]; /** Home's globe: lit as the Earth is now. */ lit?: boolean }) => {
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed3d, setFailed3d] = useState(false);
  const [land, setLand] = useState<LandBuffers | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const size = useStageSize(stage);
  const sun = useSun(lit);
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

  const still = <StaticGlobe shapes={shapes} centre={centre} ring={ring} highlight={highlight} sun={sun} places={places} onPick={onPick} />;
  return (
    <div className="hero-globe" aria-hidden="true" ref={stage}>
      <div className={lit ? 'hero-globe-box hero-globe-lit' : 'hero-globe-box'} style={{ width: size, height: size }}>
        {animated && shapes && land && !failed3d ? (
          <Suspense fallback={still}>
            <HeroGlobe3D land={land} centre={centre} ring={ring} highlight={highlight} chosen={chosen} sun={sun} places={places} onPick={onPick} size={size} onError={() => setFailed3d(true)} />
          </Suspense>
        ) : (
          still
        )}
        {/* Round the disc of either globe: both are 95% of the box across. */}
        {lit ? <span className="hero-rim" /> : null}
      </div>
    </div>
  );
};
