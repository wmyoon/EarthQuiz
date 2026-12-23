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
//
// Before the Daily is played, the World's is also what the warm-up is played on (`game`; engine/warmUp.ts, approved by
// WM on 23 Dec 2026). It then turns north and south as well, has a ring in its middle, draws the places the game is
// about over the night (GlobePaint.tsx), comes nearer to show an answer, and is turned with the arrow keys too.
import { KeyboardEvent, lazy, MutableRefObject, RefObject, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { clampLat, degreesPerPx, FRONT_GROW, inFront, nearestWithin, OPENING_MS, Push, PUSH, shortWay, tapMeans, wrapLng } from '../engine/globeTurn';
import { AIM_PUSH, Painted } from '../engine/warmUp';
import type { GlobeLens } from '../lib/globeLens';
import { orthographic, orthographicInvert, orthographicPath } from '../lib/projection';
import { nightPath, subsolar } from '../lib/sun';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand } from '../surfaces/landLoader';
import { Point, RegionGeometry } from '../types';
import { untilReloaded } from '../ui/Recovery';
import type { PlaceMark } from './frontPlaces';
import { useGlobeHand } from './globeHand';
import { GlobePaint } from './GlobePaint';
import type { GlobeMotion, GlobeView } from './heroGlobeScene';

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
  /** The degrees one px of drag turns it, sideways and up or down. */
  dragDegrees: () => { east: number; north: number };
  /** A finger is on it: it stops. */
  grab: () => void;
  /** Turned by the finger that holds it, in degrees, east and north positive. */
  turnBy: (east: number, north: number) => void;
  /** Let go after a drag, at this many degrees a second: a push may run on. */
  letGo: (east: number, north: number, push?: Push) => void;
  /** Let go without having been turned: as if it had not been touched. */
  free: () => void;
  /** Turned to a longitude, the short way round, in this many ms (by how far it is, if none are given); to a latitude and nearer too, if told. */
  turnTo: (to: { lng: number; lat?: number; near?: number }, ms?: number) => void;
  /** Back to the whole globe, wherever it faces. */
  stepBack: () => void;
  /** How it is seen now, for what is drawn over it. */
  lens: () => GlobeLens;
  /** The day's place whose mark is nearest a point, within a tap's reach and on the half in view; or null. */
  markAt: (x: number, y: number) => number | null;
  /** The place on the globe under a point, or null off it. */
  pick: (x: number, y: number) => Point | null;
};
/** Told where the globe faces and what it is doing, whenever either changes; and how fast it runs on after a push, in degrees a second. */
type OnFacing = (view: GlobeView, motion: GlobeMotion, speed: number) => void;

/** The warm-up, while it can be played: what of it is drawn on the globe, and what it is told of the hand and the globe. */
export type GlobeGame = {
  painted: Painted;
  /** An answer is showing: the globe doesn't turn by itself. */
  waiting: boolean;
  /** What the globe is, and what the keys do, for a screen reader. */
  label: string;
  /** A hand is on the globe (or an arrow key has turned it). */
  onHand: () => void;
  /** The finger on it moves at this many px a second. */
  onPace: (pxPerSecond: number) => void;
  /** The hand has left it: after a drag, or after a tap at (x, y). */
  onLeft: (tap?: { x: number; y: number }) => void;
  /** Where it faces and what it is doing; `pace`: how fast it runs on, in px a second. */
  onView: (view: GlobeView, motion: GlobeMotion, pace: number) => void;
  /** Enter pressed on it. */
  onEnter: () => void;
};

/** SVG path for one geometry on the visible hemisphere of a globe of radius `r`; far-side rings are dropped, near-repeat points too. */
const orthoPath = (geometry: RegionGeometry, project: ReturnType<typeof orthographic>, r = R): string => orthographicPath(geometry, project, SIZE, r, 0.7);
/** Degrees an arrow key turns the whole globe; fewer when it is nearer. */
const KEY_DEG = 6;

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
  const [turned, setTurned] = useState<{ of: [number, number]; at: GlobeView } | null>(null);
  const { lng, lat, near } = turned && turned.of === opens ? turned.at : { lng: opens[0], lat: opens[1], near: 1 };
  const centre = useMemo<[number, number]>(() => [lng, lat], [lng, lat]);
  const svg = useRef<SVGSVGElement | null>(null);
  const view = useRef({ opens, lng, lat, near, places });
  view.current = { opens, lng, lat, near, places };
  // Before the picture is shown, so that what is drawn over the globe turns with it.
  useLayoutEffect(() => onFacing({ lng, lat, near }, 'still', 0), [lng, lat, near, onFacing]);
  useEffect(() => {
    let frame = 0;
    let owed = { east: 0, north: 0 };
    /** The picture's px to one of the drawing's own units. */
    const scale = (): number => (svg.current?.getBoundingClientRect().width || SIZE) / SIZE;
    // Known here at once: the picture of it may come after the next frame's turn, which goes on from this one.
    const face = (to: GlobeView): void => {
      const at = { lng: wrapLng(to.lng), lat: clampLat(to.lat), near: to.near };
      view.current = { ...view.current, ...at };
      setTurned({ of: view.current.opens, at });
    };
    const mine: GlobeDriver = {
      dragDegrees: () => {
        const radius = R * scale() * view.current.near;
        return { east: degreesPerPx(radius, view.current.lat), north: degreesPerPx(radius, 0) };
      },
      grab: () => undefined,
      // One picture a frame, however many times the finger is read in it.
      turnBy: (east, north) => {
        owed = { east: owed.east + east, north: owed.north + north };
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const by = owed;
          owed = { east: 0, north: 0 };
          const now = view.current;
          face({ lng: now.lng + by.east, lat: now.lat + by.north, near: now.near });
        });
      },
      letGo: () => undefined,
      free: () => undefined,
      turnTo: (to) => {
        owed = { east: 0, north: 0 };
        const now = view.current;
        face({ lng: to.lng, lat: to.lat ?? now.lat, near: to.near ?? now.near });
      },
      stepBack: () => {
        if (view.current.near !== 1) face({ lng: view.current.lng, lat: view.current.lat, near: 1 });
      },
      lens: () => ({ lng: view.current.lng, lat: view.current.lat, eye: Infinity, scale: R * scale() * view.current.near, ground: 1 }),
      markAt: (x, y) => {
        const { places: marked, lng: at, lat: up } = view.current;
        if (!marked?.length) return null;
        const project = orthographic(at, up);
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
        const r = R * view.current.near;
        const hit = orthographicInvert(view.current.lng, view.current.lat)((x / by - SIZE / 2) / r, (SIZE / 2 - y / by) / r);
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
      if (highlight.has(id)) lit += orthoPath(g, project, R * near);
      else land += orthoPath(g, project, R * near);
    }
    return { land, lit, context: shapes.contextLand.map((c) => orthoPath(c.geometry, project, R * near)).join('') };
  }, [shapes, centre, near, highlight]);
  const ringXY = useMemo(() => {
    if (!ring) return null;
    const [x, y, visible] = orthographic(centre[0], centre[1])(ring.point.lng, ring.point.lat);
    return visible ? { x: SIZE / 2 + R * x, y: SIZE / 2 - R * y } : null;
  }, [ring, centre]);
  // Drawn past the rim and cut to the disc, so the blur softens the line between day and night and not the rim.
  const night = useMemo(() => (sun ? nightPath(orthographic(centre[0], centre[1]), sun, SIZE, R * near, 1.25) : null), [sun, centre, near]);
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
  drive,
  game = null,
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
  /** Filled with what the globe that is drawn does for the hand (one and the same ref for as long as the globe is there). */
  drive?: MutableRefObject<GlobeDriver | null>;
  /** The warm-up, while it can be played. */
  game?: GlobeGame | null;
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
  const own = useRef<GlobeDriver | null>(null);
  const driver = drive ?? own;
  const facing = useRef<GlobeView | null>(null);
  /** Draws what lies over the globe again, for each picture it turns in (GlobePaint.tsx). */
  const paint = useRef<(() => void) | null>(null);
  const said = useRef('');
  const doing = useRef<GlobeMotion>('still');
  const [front, setFront] = useState<number | null>(null);
  /** `front`: the place in front. `aim`: the one a tap is turning to. `from`: the one last turned to. `named`: the opening is over. */
  const hand = useRef<{ front: number | null; aim: number | null; from: number | null; named: boolean }>({ front: null, aim: null, from: null, named: false });
  const latest = useRef({ places, onPick, onFront, onOpen, game });
  latest.current = { places, onPick, onFront, onOpen, game };
  /** Which place is in front now, by the rules (engine/globeTurn.ts): told on, and drawn, only when it changes. */
  const judge = useCallback((): void => {
    const now = hand.current;
    const marked = latest.current.places;
    const lng = facing.current?.lng ?? null;
    const next = marked && lng !== null && now.named ? inFront(marked.map((place) => shortWay(lng, place.lng)), now.front, now.aim) : null;
    if (next === now.front) return;
    now.front = next;
    setFront(next);
    latest.current.onFront?.(next);
  }, []);
  /**
   * For the browser tests. The globe says where it faces on every frame it turns, so this is written straight to the
   * page, and only when what is written has changed (a tenth of a degree, or what it is doing).
   */
  const say = useCallback((): void => {
    const view = facing.current;
    if (!view || !box.current) return;
    const says = `${view.lng.toFixed(1)} ${view.lat.toFixed(1)} ${view.near.toFixed(2)} ${doing.current}`;
    if (says === said.current) return;
    said.current = says;
    box.current.setAttribute('data-facing', view.lng.toFixed(1));
    box.current.setAttribute('data-latitude', view.lat.toFixed(1));
    box.current.setAttribute('data-near', view.near.toFixed(2));
    box.current.setAttribute('data-motion', doing.current);
  }, []);
  // The flat globe says so before its box is there to be written on.
  useLayoutEffect(say, [say]);
  const onFacing = useCallback<OnFacing>(
    (view, motion, speed) => {
      facing.current = view;
      doing.current = motion;
      // The turn a tap asked for is over: the place it went to has had the front from the tap (judge), and from here
      // keeps it only as any place in front does. A finger that lands on the globe meanwhile stops it, and the place
      // stays named until that press is known for a drag or for the next tap: tapping round the five quickly, the
      // line goes from one name to the next and never back to its first words between them.
      if (motion !== 'turn' && motion !== 'held') hand.current.aim = null;
      say();
      judge();
      paint.current?.();
      latest.current.game?.onView(view, motion, speed && driver.current ? speed / driver.current.dragDegrees().north : 0);
    },
    [judge, say, driver],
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
    tips: game !== null,
    onGrab: () => {
      hand.current.named = true;
      driver.current?.grab();
      judge();
      latest.current.game?.onHand();
    },
    onDrag: (right, down, pace) => {
      const drive = driver.current;
      if (!drive) return;
      // The globe now goes where the finger takes it: no place is being turned to.
      hand.current.aim = null;
      const by = drive.dragDegrees();
      drive.turnBy(-right * by.east, down * by.north);
      latest.current.game?.onPace(pace);
    },
    onLetGo: (right, down) => {
      const drive = driver.current;
      if (!drive) return;
      const by = drive.dragDegrees();
      const { game: playing } = latest.current;
      drive.letGo(-right * by.east, down * by.north, playing ? AIM_PUSH : PUSH);
      playing?.onLeft();
    },
    onDrop: () => {
      const { game: playing } = latest.current;
      if (playing) driver.current?.letGo(0, 0);
      else driver.current?.free();
      playing?.onLeft();
    },
    onTap: (x, y) => {
      const drive = driver.current;
      if (!drive) return;
      // In the warm-up any touch is a hand on the globe: it rests, and then turns by itself again.
      if (latest.current.game) {
        drive.letGo(0, 0);
        latest.current.game.onLeft({ x, y });
        return;
      }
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
      drive.turnTo({ lng: marked![what.turn].lng });
      judge();
    },
  }, box);

  const wasHeld = useRef(false);
  useEffect(() => {
    if (held) driver.current?.grab();
    else if (wasHeld.current) driver.current?.letGo(0, 0);
    wasHeld.current = held;
  }, [held, driver]);

  /** The warm-up by keyboard: the arrow keys turn the globe, a step at a time, and Enter is Guess. */
  const onKeyDown = (event: KeyboardEvent): void => {
    const drive = driver.current;
    if (!drive || !game || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      game.onEnter();
      return;
    }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!way) return;
    event.preventDefault();
    const step = KEY_DEG / (facing.current?.near ?? 1);
    drive.grab();
    game.onHand();
    drive.turnBy(way[0] * step, way[1] * step);
    drive.letGo(0, 0);
    game.onLeft();
  };
  const lens = useCallback(() => driver.current?.lens() ?? null, [driver]);

  const drawn = { front, driver, onFacing };
  const still = <StaticGlobe shapes={shapes} centre={centre} ring={ring} highlight={highlight} sun={sun} places={places} {...drawn} />;
  return (
    <div className="hero-globe" aria-hidden={game ? undefined : true} ref={stage}>
      <div
        className={`hero-globe-box${lit ? ' hero-globe-lit' : ''}${game ? ' hero-globe-game' : ''}`}
        style={{ width: size, height: size }}
        ref={box}
        data-front={front ?? undefined}
        {...handlers}
        {...(game ? { role: 'application', 'aria-roledescription': 'globe', 'aria-label': game.label, tabIndex: 0, onKeyDown } : null)}
      >
        {animated && shapes && land && !failed3d ? (
          <Suspense fallback={still}>
            <HeroGlobe3D land={land} centre={centre} ring={ring} highlight={highlight} chosen={chosen} sun={sun} places={places} size={size} onError={() => setFailed3d(true)} opensAt={facing} waiting={game?.waiting ?? false} {...drawn} />
          </Suspense>
        ) : (
          still
        )}
        {game && shapes ? (
          <>
            <GlobePaint size={size} shapes={shapes} painted={game.painted} lens={lens} again={paint} />
            <svg className={game.painted.ring ? 'hero-aim' : 'hero-aim hero-aim-off'} viewBox="-16 -16 32 32" aria-hidden="true">
              <circle className="hero-aim-halo" r="10" />
              <circle className="hero-aim-ring" r="10" />
              <circle className="hero-aim-halo-dot" r="2.4" />
              <circle className="hero-aim-dot" r="1.4" />
            </svg>
          </>
        ) : null}
        {/* Round the disc of either globe: both are 95% of the box across. */}
        {lit ? <span className="hero-rim" /> : null}
      </div>
    </div>
  );
};
