// The Play screen's globe (Phase 3c, WM #2: the globe is the main way to choose). First paint is a
// static SVG globe drawn from the coarse globe set (no three.js); where the device can run it, a slowly
// rotating 3D globe replaces it once loaded.
//
// A tap on land picks that place's region (`onPick` gets the point; the screen decides what it means).
// The globe is a shortcut only: the region buttons beside it do the same, so it stays hidden from
// screen readers and takes no keyboard focus, and nothing needs dragging (WCAG 2.5.7).
//
// On Home (`lit`) it is lit as the Earth is at that moment, the half turned from the sun drawn as night, with a rim
// round it and its shadow under it (WM, 22 Dec 2026; board P15). Once today's Daily is played, the day's five places
// are marked on it, each in the colour of its answer's band (`places`; board P16).
//
// Home's globe turns by hand (WM's yes of 23 Dec 2026): a finger or the mouse dragged sideways turns it east and
// west, north staying up, and a push runs on and slows. Up and down are left to the page. Once the places are marked,
// the one nearest the middle is in front: its mark is larger and Home names it under the globe. A tap on a mark turns
// it to the middle, a tap on the mark in front opens that answer (`onOpen`), and a tap anywhere else turns to the next
// place in the order asked, so nothing needs a drag. The rules and their settings are in engine/globeTurn.ts; this
// file reads the hand (globeHand.ts) and tells whichever globe is drawn, flat or 3D, what to do (GlobeDriver).
// It is still a picture to a screen reader and a keyboard: all of it is in the banner's Answers.
import { lazy, MutableRefObject, RefObject, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { degreesPerPx, FRONT_GROW, inFront, nearestWithin, OPENING_MS, shortWay, tapMeans, wrapLng } from '../engine/globeTurn';
import { orthographic, orthographicInvert, orthographicPath } from '../lib/projection';
import { nightPath, subsolar } from '../lib/sun';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand } from '../surfaces/landLoader';
import { Point, RegionGeometry } from '../types';
import { untilReloaded } from '../ui/Recovery';
import type { PlaceMark } from './frontPlaces';
import { useGlobeHand } from './globeHand';
import type { GlobeMotion } from './heroGlobeScene';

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

/** What either globe, flat or 3D, does for the hand. Lengths are CSS px of the globe's box, from its top left. */
export type GlobeDriver = {
  /** The degrees of longitude one px of sideways drag turns it. */
  dragDegrees: () => number;
  /** A finger is on it: it stops. */
  grab: () => void;
  /** Turned by the finger that holds it, east positive. */
  turnBy: (degrees: number) => void;
  /** Let go after a drag, at this many degrees a second: a push may run on. */
  letGo: (speed: number) => void;
  /** Let go without having been turned: as if it had not been touched. */
  free: () => void;
  /** Turned to a longitude, the short way round. */
  turnTo: (lng: number) => void;
  /** The day's place whose mark is nearest a point, within a tap's reach and on the half in view; or null. */
  markAt: (x: number, y: number) => number | null;
  /** The place on the globe under a point, or null off it. */
  pick: (x: number, y: number) => Point | null;
};
/** Told where the globe faces and what it is doing, whenever either changes. */
type OnFacing = (lng: number, motion: GlobeMotion) => void;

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
/** What the globe that is drawn is given besides: the place in front, and how it answers to the hand. */
type DrawnProps = {
  /** The place in front (its number in `places`), drawn larger; or null. */
  front: number | null;
  driver: MutableRefObject<GlobeDriver | null>;
  onFacing: OnFacing;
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

/**
 * The flat globe. It turns by a drag too, a picture for each frame of it, and to a place at once: it never turns by
 * itself and never runs on, which is also what a phone set to reduce motion is to have.
 */
const StaticGlobe = ({ shapes, centre: opens, ring, highlight, sun, places, front, driver, onFacing }: GlobeProps & DrawnProps & { shapes: GlobeShapes | null; sun: Point | null }) => {
  // Where the hand has turned it to, until the screen says where it faces afresh (`opens` is then another one).
  const [turned, setTurned] = useState<{ of: [number, number]; lng: number } | null>(null);
  const lng = turned && turned.of === opens ? turned.lng : opens[0];
  const centre = useMemo<[number, number]>(() => [lng, opens[1]], [lng, opens]);
  const svg = useRef<SVGSVGElement | null>(null);
  const view = useRef({ opens, lng, places });
  view.current = { opens, lng, places };
  useEffect(() => onFacing(lng, 'still'), [lng, onFacing]);
  useEffect(() => {
    let frame = 0;
    let owed = 0;
    /** The picture's px to one of the drawing's own units. */
    const scale = (): number => (svg.current?.getBoundingClientRect().width || SIZE) / SIZE;
    const face = (to: number): void => setTurned({ of: view.current.opens, lng: wrapLng(to) });
    const mine: GlobeDriver = {
      dragDegrees: () => degreesPerPx(R * scale(), view.current.opens[1]),
      grab: () => undefined,
      // One picture a frame, however many times the finger is read in it.
      turnBy: (degrees) => {
        owed += degrees;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const by = owed;
          owed = 0;
          face(view.current.lng + by);
        });
      },
      letGo: () => undefined,
      free: () => undefined,
      turnTo: (to) => {
        owed = 0;
        face(to);
      },
      markAt: (x, y) => {
        const { places: marked, lng: at, opens: from } = view.current;
        if (!marked?.length) return null;
        const project = orthographic(at, from[1]);
        const by = scale();
        return nearestWithin(
          marked.map((place) => {
            const [px, py, visible] = project(place.lng, place.lat);
            return visible ? { x: (SIZE / 2 + R * px) * by, y: (SIZE / 2 - R * py) * by } : null;
          }),
          x,
          y,
        );
      },
      pick: (x, y) => {
        const by = scale();
        const hit = orthographicInvert(view.current.lng, view.current.opens[1])((x / by - SIZE / 2) / R, (SIZE / 2 - y / by) / R);
        return hit ? { lng: hit[0], lat: hit[1] } : null;
      },
    };
    driver.current = mine;
    return () => {
      cancelAnimationFrame(frame);
      if (driver.current === mine) driver.current = null;
    };
  }, [driver]);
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
    // The place in front is drawn last, over the others, and larger.
    return places
      .map((place, i) => ({ place, i }))
      .sort((a, b) => Number(a.i === front) - Number(b.i === front))
      .flatMap(({ place, i }) => {
        const [x, y, visible] = project(place.lng, place.lat);
        if (!visible) return [];
        return [{ band: place.band, front: i === front, x: SIZE / 2 + R * x, y: SIZE / 2 - R * y, narrow: Math.sqrt(Math.max(0, 1 - x * x - y * y)), turn: (Math.atan2(-y, x) * 180) / Math.PI }];
      });
  }, [places, centre, front]);

  return (
    <svg className="hero-globe-svg" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false" ref={svg}>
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
            <g key={i} transform={`translate(${mark.x.toFixed(1)} ${mark.y.toFixed(1)}) rotate(${mark.turn.toFixed(1)}) scale(${(mark.narrow * (mark.front ? FRONT_GROW : 1)).toFixed(3)} ${mark.front ? FRONT_GROW : 1})`}>
              <circle className={mark.front ? `hero-place ${mark.band} hero-place-front` : `hero-place ${mark.band}`} r={PLACE_R} />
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
  onFront,
  onOpen,
  held = false,
}: Partial<GlobeProps> & {
  centre: [number, number];
  /** Home's globe: lit as the Earth is now, and turned by hand. */
  lit?: boolean;
  /** Which of `places` is in front (its number in the order given), or null: told whenever it changes. */
  onFront?: (index: number | null) => void;
  /** The mark of the place in front was tapped. */
  onOpen?: (index: number) => void;
  /** Something is open over it: it stays as it is, and turns by itself again a moment after that closes. */
  held?: boolean;
}) => {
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

  // The hand. Whichever globe is drawn answers to it through `driver`, and says where it faces (`facing`): the 3D
  // globe opens where the flat one before it was left.
  const box = useRef<HTMLDivElement | null>(null);
  const driver = useRef<GlobeDriver | null>(null);
  const facing = useRef<number | null>(null);
  const said = useRef('');
  const [front, setFront] = useState<number | null>(null);
  /** `front`: the place in front. `aim`: the one a tap is turning to. `from`: the one last turned to. `named`: the opening is over. */
  const hand = useRef<{ front: number | null; aim: number | null; from: number | null; named: boolean }>({ front: null, aim: null, from: null, named: false });
  const latest = useRef({ places, onPick, onFront, onOpen });
  latest.current = { places, onPick, onFront, onOpen };
  /** Which place is in front now, by the rules (engine/globeTurn.ts): told on, and drawn, only when it changes. */
  const judge = useCallback((): void => {
    const now = hand.current;
    const marked = latest.current.places;
    const lng = facing.current;
    const next = marked && lng !== null && now.named ? inFront(marked.map((place) => shortWay(lng, place.lng)), now.front, now.aim) : null;
    if (next === now.front) return;
    now.front = next;
    setFront(next);
    latest.current.onFront?.(next);
  }, []);
  const onFacing = useCallback<OnFacing>(
    (lng, motion) => {
      facing.current = lng;
      // The turn a tap asked for is over: the place it went to has had the front from the tap (judge), and from here
      // keeps it only as any place in front does. A finger that lands on the globe meanwhile stops it, and the place
      // stays named until that press is known for a drag or for the next tap: tapping round the five quickly, the
      // line goes from one name to the next and never back to its first words between them.
      if (motion !== 'turn' && motion !== 'held') hand.current.aim = null;
      // For the browser tests. The globe says where it faces on every frame it turns, so this is written straight to
      // the page, and only when what is written has changed (a tenth of a degree, or what it is doing).
      const says = `${lng.toFixed(1)} ${motion}`;
      if (says !== said.current && box.current) {
        said.current = says;
        box.current.setAttribute('data-facing', lng.toFixed(1));
        box.current.setAttribute('data-motion', motion);
      }
      judge();
    },
    [judge],
  );
  // New marks, or none: nothing is in front at first. For a moment the line under the globe says what the marks are;
  // a touch ends that moment at once.
  useEffect(() => {
    hand.current = { ...hand.current, aim: null, from: null, named: false };
    judge();
    if (!places) return undefined;
    const timer = window.setTimeout(() => {
      hand.current.named = true;
      judge();
    }, OPENING_MS);
    return () => window.clearTimeout(timer);
  }, [places, judge]);
  const handlers = useGlobeHand({
    turns: lit,
    onGrab: () => {
      hand.current.named = true;
      driver.current?.grab();
      judge();
    },
    onDrag: (px) => {
      const drive = driver.current;
      if (!drive) return;
      // The globe now goes where the finger takes it: no place is being turned to.
      hand.current.aim = null;
      drive.turnBy(-px * drive.dragDegrees());
    },
    onLetGo: (pxPerSecond) => {
      const drive = driver.current;
      drive?.letGo(-pxPerSecond * drive.dragDegrees());
    },
    onDrop: () => driver.current?.free(),
    onTap: (x, y) => {
      const drive = driver.current;
      if (!drive) return;
      drive.free();
      const { places: marked, onPick: pick, onOpen: open } = latest.current;
      const hit = lit && marked ? drive.markAt(x, y) : null;
      // A tap on land picks a region where the screen asks for that (the Games page's globe did; Home's does not yet).
      if (hit === null && pick) {
        const point = drive.pick(x, y);
        if (point) pick(point);
        return;
      }
      const what = lit && marked ? tapMeans(hit, hand.current.front, hand.current.from, marked.length) : null;
      if (!what) return;
      if ('open' in what) {
        open?.(what.open);
        return;
      }
      hand.current.aim = what.turn;
      hand.current.from = what.turn;
      drive.turnTo(marked![what.turn].lng);
      judge();
    },
  }, box);

  const wasHeld = useRef(false);
  useEffect(() => {
    if (held) driver.current?.grab();
    else if (wasHeld.current) driver.current?.letGo(0);
    wasHeld.current = held;
  }, [held]);

  const drawn = { front, driver, onFacing };
  const still = <StaticGlobe shapes={shapes} centre={centre} ring={ring} highlight={highlight} sun={sun} places={places} {...drawn} />;
  return (
    <div className="hero-globe" aria-hidden="true" ref={stage}>
      <div className={lit ? 'hero-globe-box hero-globe-lit' : 'hero-globe-box'} style={{ width: size, height: size }} ref={box} data-front={front ?? undefined} {...handlers}>
        {animated && shapes && land && !failed3d ? (
          <Suspense fallback={still}>
            <HeroGlobe3D land={land} centre={centre} ring={ring} highlight={highlight} chosen={chosen} sun={sun} places={places} size={size} onError={() => setFailed3d(true)} opensAt={facing} {...drawn} />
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
