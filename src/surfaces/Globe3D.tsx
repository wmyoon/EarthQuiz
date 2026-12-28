// The 3D globe surface (lazy chunk: three.js never loads for the 2D modes or the first paint).
//
// Fairness rules this file keeps:
// - picks are a raycast to latitude/longitude; scoring happens elsewhere on the detailed geometry;
// - the camera never starts near the target: it stays where the player left it, or over the last right answer;
// - nothing about the target is drawn until `reveal` is set;
// - in a round, a touch screen has a crosshair: rotate the globe under a fixed reticle and press
//   "Drop pin", so small countries don't depend on finger size.
import { CSSProperties, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { unitAtPoint } from '../engine/questions';
import { mainPartBounds } from '../lib/geo';
import { shortEnglishName } from '../lib/strings';
import { Point } from '../types';
import { prefersReducedMotion } from './capability';
import { heightInView, shareInView, useRoom } from './fitScreen';
import { fillWindow, followFinger, kmPerPixel, MAX_ALTITUDE, MIN_ALTITUDE, showBoth, slideUp } from './globeCamera';
import { landParts, sliceLandBuffers } from './landBuild';
import { LAND_RESOLUTION, loadQuestionLand, sharpenLand, WorldLand } from './landLoader';
import { LAND_ALTITUDE, LandLayer, RAISED_ALTITUDE, useSceneObject } from './landMesh';
import { describePosition } from './describe';
import { DROP, playDrop } from '../ui/sound';
import { token } from '../ui/theme';
import { FallbackReason, showGuessOnReveal, SurfaceProps } from './types';
import { FINGER_PX, mainlandPlaceAt, markerRing, markersOverLand, ON_A_MAINLAND, scopeMarkers } from '../lib/smallPlaces';

// Colours come from the design tokens (light or dark theme), read once per mount.
const readColours = () => ({
  ocean: token('--color-ocean', '#1d2b3a'),
  land: token('--color-land', '#f2dfce'),
  context: token('--color-context-land', '#a89a8d'),
  border: token('--color-land-line', 'rgba(29, 43, 58, 0.85)'),
  target: token('--color-target', '#990f3d'),
  atmosphere: token('--color-atmosphere', '#f6c9a8'),
  arc: token('--color-on-ocean', '#fff1e5'),
  marker: token('--color-small-place', 'rgba(255, 241, 229, 0.75)'),
  onTarget: token('--color-target-edge', '#fff1e5'),
});

/**
 * The small places' circles lie just over the land, or over a place lifted out of it, and each stretch is in a colour
 * that shows on what is under it: in Learn (WM, 27 Dec 2026: Liechtenstein and Andorra, with no sea in their circles,
 * had none to be seen or tapped) and in a round (WM, 28 Dec 2026). Only where the land is to be blank, in Pinpoint's
 * Borders hidden until the answer is in, do they lie between the sea and the land, and so show on the sea alone.
 */
const SEA_RING_ALTITUDE = 0.002;
const RING_LIFT = 0.001;
type Circle = { id: string; ring: Array<Point & { alt?: number }>; over?: Array<string | null> };

/**
 * A capital on Learn's globe: a page element, not a 3D point, so it is a round dot from any angle (the globe's points
 * are columns, which looked like dashes seen from the side). The outer element is what the globe centres on the
 * place; it has no size, so the dot sits on the place and the chosen capital's name starts just right of it.
 */
const capitalElement = (d: object): HTMLElement => {
  const { name } = d as { name?: string };
  const outer = document.createElement('div');
  outer.className = name ? 'globe-capital chosen' : 'globe-capital';
  const dot = document.createElement('span');
  dot.className = 'globe-capital-dot';
  outer.appendChild(dot);
  if (name) {
    const label = document.createElement('span');
    label.className = 'globe-capital-name';
    label.textContent = name;
    outer.appendChild(label);
  }
  return outer;
};

/**
 * The pin on Pinpoint's tile, its tip at 0, 0. It is a page element too, and the same one falls and then stands on the
 * globe. A dark edge round a light one: one of them always stands out, on land or on the ocean, in either theme (R13-2).
 */
const PIN = 'M0 0C-3-8-13-15.5-13-26A13 13 0 1 1 13-26C13-15.5 3-8 0 0Z';
const PinDrawing = () => (
  <svg className="pin-drawing" viewBox="-17 -42 34 46">
    <path className="halo" d={PIN} />
    <path className="edge" d={PIN} />
    <path className="body" d={PIN} />
    <path className="shade" d="M0 0C3-8 13-15.5 13-26A13 13 0 0 0 4-38.4C7-34 7.5-28 6-22C4.5-15 1.5-8 0 0Z" />
    <circle className="eye" cy="-26" r="5" />
  </svg>
);
const PinShadow = () => (
  <>
    <i className="pin-shadow" />
    <i className="pin-shadow close" />
  </>
);

/** How far it stands up from its place once the answer is in (px): .pin-rest in styles/globe.css. */
const PIN_HEAD = 32;

const RING_RGB = '153, 15, 61';

const FLY_MS = 1100; // brief: ≤ 1.2 s
// Frame-rate watchdog: skip the warm-up (shaders compile and buffers upload in the first frames; when
// three-globe built a mesh per polygon here it was 5 → 26 → 27 → 46 → 62 fps per half-second on an M1),
// then judge steady state on the median of three one-second windows.
const FPS_WARMUP_MS = 2000;
const FPS_WINDOW_MS = 1000;
const FPS_WINDOWS = 3;
const FPS_FLOOR = 30;

// Shared across questions: the camera stays where the player left it, or on the last right answer once it has
// been shown. It never moves toward a target that is still being asked.
// It starts close enough that the globe nearly fills the canvas's height, with the glow still showing
// round it (WM, 7 Dec 2026: "the globe could be bigger"; it showed at the library's 2.5, about two
// thirds of the height, because the first view change overwrote this before the globe was ready).
export const START_ALTITUDE = 1.6;
let lastView = { lat: 20, lng: 10, altitude: START_ALTITUDE };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrapLng = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;

/**
 * The ring round the answer is drawn in degrees on the globe, so a fixed size would cover a whole country once you zoom
 * in (WM, 7 Dec 2026). Its size follows the camera instead: the same size on screen at every zoom.
 */
const RING_REF_ALTITUDE = 2.2;
const ringScaleFor = (altitude: number): number => clamp(altitude / RING_REF_ALTITUDE, 0.04, 1.5);

/** Altitude that frames a place of this area (km²) after the fly-to. */
const altitudeFor = (areaKm2: number): number => clamp(Math.sqrt(Math.max(areaKm2, 1)) / 1800, 0.25, 1.6);

type Props = SurfaceProps & {
  /** Turn the globe under a crosshair and press the button, rather than tap or click the place (MapOptions). */
  crosshair: boolean;
  onFallback: (reason: FallbackReason) => void;
};

const NO_MARKERS: object[] = [];

const Globe3D = ({ units, contextGeometries, borderless = false, guess, onGuess, reveal, onSubmitRequest, onReady, ignoreTap, onSkip, actionsHost, ariaLabel, pinDescription, browse = false, crosshair, onFallback, maxHeight, onPinMethod, capitals }: Props) => {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [world, setWorld] = useState<WorldLand | null>(null);
  // The frame's own size: the globe is drawn over all of it.
  const [{ width, tall }, setSize] = useState({ width: 0, tall: 0 });
  // The page says how to place a pin when Submit comes first: with the crosshair, a tap on the globe does
  // nothing and Drop pin is the way (WM, 7 Dec 2026). Back to 'tap' if the flat map takes over.
  useEffect(() => {
    onPinMethod?.(crosshair && !browse ? 'crosshair' : 'tap');
    return () => onPinMethod?.('tap');
  }, [crosshair, browse, onPinMethod]);
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [reticleText, setReticleText] = useState('');
  // Set once the globe has rendered, so a reveal that arrived earlier (Learn opened on a place) still plays.
  const [ready, setReady] = useState(false);
  const [ringScale, setRingScale] = useState(() => ringScaleFor(lastView.altitude));
  // Pinpoint's Borders hidden: nothing on the land until the answer is in.
  const blank = borderless && !reveal;
  // Circles around the small places (all of them, every question), so the Maldives can be found. Each at the land's
  // height and at a raised place's, with the place each of its points is over.
  const landCircles = useMemo(
    () =>
      (blank ? [] : markersOverLand(units)).map(({ id, ring, over }) => {
        const at = (altitude: number): Circle => ({ id, over, ring: ring.map((point) => ({ ...point, alt: altitude + RING_LIFT })) });
        return { id, over, low: at(LAND_ALTITUDE), high: at(RAISED_ALTITUDE) };
      }),
    [blank, units],
  );
  const targetId = reveal?.target.id;
  const markers = useMemo((): Circle[] => {
    // Blank land: the islands' circles alone, on the sea.
    if (blank) return scopeMarkers(units).filter((m) => !ON_A_MAINLAND.has(m.id)).map((m) => ({ id: m.id, ring: markerRing(m) }));
    // Raised with the chosen place where it is that place's own, or runs over it: under it, that stretch would be hidden.
    return landCircles.map((c) => (targetId && (c.id === targetId || c.over.includes(targetId)) ? c.high : c.low));
  }, [units, landCircles, blank, targetId]);
  // The globe has arrived: a pin can go down (again for each question it stays up for, as `onReady` changes with it).
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);
  // Learn's capitals (WM, 21 Dec 2026): a dot each, the chosen place's larger and named.
  const capitalDots = useMemo(() => (ready ? (capitals ?? []).map((c) => ({ ...c.point, id: c.id, name: c.name })) : []), [capitals, ready]);
  const flyingRef = useRef(false);
  const movedSinceDropRef = useRef(true);
  // A finger or mouse is on the globe (between the controls' start and end). Only a move while it is, the
  // mouse's wheel or a key calls off a drop: the glide after a swipe never does (WM, 7 Dec 2026).
  const touchingRef = useRef(false);
  // Drop pin was pressed and the pin is on its way down: once it lands it is the answer, with no Submit, and moving
  // the globe before then calls it off, leaving no mark (WM, 16 Dec 2026).
  const [dropping, setDropping] = useState(false);
  const landedRef = useRef(false);
  const fallRef = useRef<HTMLSpanElement | null>(null);
  // The answer is in, and the pin that fell still shows: the globe has to draw its own first.
  const [handingOver, setHandingOver] = useState(false);
  const showPin = Boolean(guess) && showGuessOnReveal(reveal, browse);
  // Where the globe puts its own pin (htmlElement, below).
  const pinHost = useMemo(() => {
    const el = document.createElement('div');
    el.className = 'globe-pin';
    return el;
  }, []);
  const reducedMotion = useMemo(prefersReducedMotion, []);
  const COLOURS = useMemo(readColours, []);
  const watchdogAlive = useRef(true);
  useEffect(
    () => () => {
      watchdogAlive.current = false;
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    loadQuestionLand()
      .then((first) => alive && setWorld(first))
      .catch(() => onFallback('error'));
    return () => {
      alive = false;
    };
  }, [onFallback]);
  // The sharper coasts take over once the globe is on screen. If they can't be built, the first ones stay.
  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    void sharpenLand().then((sharper) => alive && sharper && setWorld(sharper));
    return () => {
      alive = false;
    };
  }, [ready]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const observer = new ResizeObserver(() => {
      const box = frame.getBoundingClientRect();
      // Never a hair short of the frame, which cuts off what is over.
      const size = { width: Math.round(box.width), tall: Math.ceil(box.height) };
      setSize((was) => (was.width === size.width && was.tall === size.tall ? was : size));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  // In a round the frame is as tall as the screen has left between the question above it and the button at the foot
  // (fitScreen.ts), so the whole question fits a 375×548 phone without scrolling (WM, 8 Dec 2026). It asks for no more
  // than its width, and on a tall phone it takes the rest (styles/round.css). Until that is measured, the screen less 214 px.
  const [screenH, setScreenH] = useState(() => window.visualViewport?.height ?? window.innerHeight);
  useEffect(() => {
    const onResize = (): void => setScreenH(window.visualViewport?.height ?? window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const room = useRoom('.globe-canvas', !maxHeight && !browse && !reveal);
  const height = Math.round(maxHeight ? clamp(Math.min(width, maxHeight), 140, 560) : clamp(Math.min(width, room ?? screenH - 214), 180, 560));

  // All the land as one mesh (its buffers are shared with the other globes); the answer, once revealed, is
  // a second small mesh lifted out of the map in the answer colour. It is cut from the land on screen, so the two
  // match, and the page isn't held up filling it in again.
  const land = useMemo(() => (world ? new LandLayer(world.buffers, () => COLOURS.land, COLOURS.border) : null), [world, COLOURS]);
  useEffect(() => () => land?.dispose(), [land]);
  useEffect(() => {
    land?.recolour((id, context) => (id === targetId ? COLOURS.target : context && !blank ? COLOURS.context : COLOURS.land));
    land?.showBorders(!blank);
  }, [land, targetId, blank, COLOURS]);
  const raised = useMemo(() => {
    if (!world || !targetId) return null;
    const geometry = world.shapes.units.get(targetId);
    if (!geometry) return null;
    const parts = landParts({ ...world.shapes, units: new Map([[targetId, geometry]]), contextLand: [] });
    return new LandLayer(sliceLandBuffers(world.buffers, parts, new Set([targetId]), LAND_RESOLUTION), () => COLOURS.target, COLOURS.border, LAND_ALTITUDE);
  }, [world, targetId, COLOURS]);
  // When this answer began to rise: if the sharper land takes over meanwhile, its copy carries on from there.
  const rise = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    if (!raised || !targetId) {
      rise.current = null;
      return undefined;
    }
    if (rise.current?.id !== targetId) rise.current = { id: targetId, at: performance.now() };
    raised.raise(RAISED_ALTITUDE, reducedMotion ? 0 : 400, rise.current.at);
    return () => raised.dispose();
  }, [raised, targetId, reducedMotion]);
  useSceneObject(globeRef, land?.group ?? null);
  useSceneObject(globeRef, raised?.group ?? null);
  const globeMaterial = useMemo(() => new MeshPhongMaterial({ color: COLOURS.ocean, shininess: 4 }), [COLOURS]);
  // Freed when replaced or on leaving (audit C-11, 13 Dec 2026).
  useEffect(() => () => globeMaterial.dispose(), [globeMaterial]);

  // Where a question starts: the player's own view. With no borders, close in there is only land, and nothing to steer
  // by: then no closer than the whole globe.
  const startView = useCallback(() => ({ ...lastView, altitude: Math.max(lastView.altitude, borderless ? START_ALTITUDE : 0) }), [borderless]);

  // Restore the player's last view once the globe exists. Until then, view changes are the library's own
  // starting camera (altitude 2.5), not the player's, so they mustn't overwrite the saved view.
  const readyRef = useRef(false);
  const onGlobeReady = useCallback(() => {
    const globe = globeRef.current;
    if (!globe) return;
    fillWindow(globe);
    globe.pointOfView(startView(), 0);
    readyRef.current = true;
    setReady(true);
    const controls = globe.controls();
    controls.enableDamping = !reducedMotion;
    controls.addEventListener('start', () => {
      touchingRef.current = true;
    });
    followFinger(globe);
    controls.addEventListener('end', () => {
      touchingRef.current = false;
    });
    // three-globe: radius 100, camera distance = 100 × (1 + altitude).
    controls.minDistance = 100 * (1 + MIN_ALTITUDE);
    controls.maxDistance = 100 * (1 + MAX_ALTITUDE);

    // Frame-rate watchdog: after the warm-up, if the median steady-state second is under 30 fps, use
    // the flat map. Hidden tabs are throttled by the browser, so a hidden window starts over.
    // Skipped under browser automation (navigator.webdriver): test machines render WebGL in software,
    // so the check would measure the harness, not a player's device, and swap surfaces mid-test.
    if (navigator.webdriver) return;
    const readyAt = performance.now();
    const rates: number[] = [];
    let frames = 0;
    let start = 0;
    const tick = (now: number): void => {
      if (!watchdogAlive.current) return;
      if (document.visibilityState !== 'visible' || now - readyAt < FPS_WARMUP_MS) {
        start = 0;
        frames = 0;
        requestAnimationFrame(tick);
        return;
      }
      if (!start) start = now;
      frames += 1;
      if (now - start < FPS_WINDOW_MS) {
        requestAnimationFrame(tick);
        return;
      }
      rates.push((frames * 1000) / (now - start));
      start = 0;
      frames = 0;
      if (rates.length < FPS_WINDOWS) {
        requestAnimationFrame(tick);
        return;
      }
      const median = [...rates].sort((a, b) => a - b)[Math.floor(rates.length / 2)];
      if (median < FPS_FLOOR) onFallback('slow');
    };
    requestAnimationFrame(tick);
  }, [onFallback, reducedMotion, startView]);

  // Its frame has another size: a longer question, or the phone turned. The library has drawn that size with the view of the
  // last one; drawn again here, before it shows, the globe never jumps.
  useEffect(() => {
    const globe = ready ? globeRef.current : undefined;
    if (!globe) return undefined;
    const observer = new ResizeObserver(() => {
      if (fillWindow(globe)) globe.renderer().render(globe.scene(), globe.camera());
    });
    observer.observe(globe.renderer().domElement);
    return () => observer.disconnect();
  }, [ready]);

  // With the crosshair, a pinch keeps the place under it. The library zooms towards the fingers, and Safari reports
  // them one at a time, so even a pinch on the crosshair slid the map sideways (WM, 16 Dec 2026).
  useEffect(() => {
    const controls = ready ? globeRef.current?.controls() : undefined;
    if (controls) controls.zoomToCursor = !crosshair;
  }, [crosshair, ready]);

  const centre = (): Point => {
    const pov = globeRef.current?.pointOfView() ?? lastView;
    return { lat: pov.lat, lng: wrapLng(pov.lng) };
  };

  const describeCentre = useCallback(() => {
    if (!keyboardActive) return;
    const pov = globeRef.current?.pointOfView();
    if (!pov) return;
    const point = { lat: pov.lat, lng: wrapLng(pov.lng) };
    if (browse) {
      // Learn: naming places is the point, and nothing is being scored. The place Choose would open.
      const unit = mainlandPlaceAt(point, units) ?? unitAtPoint(point, units);
      setReticleText(unit ? `Reticle over ${shortEnglishName(unit.name)}.` : `Reticle at ${describePosition(point, units, contextGeometries)}.`);
      return;
    }
    // Rounds: position only, never a name (Gate 1, F1).
    setReticleText(`Reticle at ${describePosition(point, units, contextGeometries)}.`);
  }, [keyboardActive, units, contextGeometries, browse]);

  // Remember the view and (for keyboard / screen-reader players) say what is under the reticle.
  const describeTimer = useRef<number | undefined>(undefined);
  const onZoom = useCallback(
    (pov: { lat: number; lng: number; altitude: number }) => {
      if (readyRef.current && !flyingRef.current && !reveal) lastView = { lat: pov.lat, lng: wrapLng(pov.lng), altitude: pov.altitude };
      // Only on a real change of zoom: each one renders the globe's props again.
      const scale = ringScaleFor(pov.altitude);
      setRingScale((current) => (Math.abs(scale / current - 1) > 0.06 ? scale : current));
      // With clicks, turning the globe leaves the pin where it was put, so Enter still sends it.
      if (touchingRef.current && crosshair) {
        movedSinceDropRef.current = true;
        setDropping(false);
      }
      window.clearTimeout(describeTimer.current);
      describeTimer.current = window.setTimeout(describeCentre, 350);
    },
    [describeCentre, reveal, crosshair],
  );
  useEffect(() => () => window.clearTimeout(describeTimer.current), []);

  const pick = (point: Point, fingerKm?: number): void => {
    if (reveal && !browse) return;
    onGuess({ lat: point.lat, lng: wrapLng(point.lng) }, fingerKm);
  };

  // Ends the glide (damping) left over from a swipe or pinch, so the globe stands still under the pin.
  // three's OrbitControls keeps the leftover motion in these fields; if a version renames them, the
  // glide simply runs out as before, and still can't call off the drop (see touchingRef).
  const stopGlide = (): void => {
    const controls = globeRef.current?.controls() as unknown as
      | { _sphericalDelta?: { set: (a: number, b: number, c: number) => void }; _panOffset?: { set: (a: number, b: number, c: number) => void }; _scale?: number }
      | undefined;
    if (!controls) return;
    controls._sphericalDelta?.set(0, 0, 0);
    controls._panOffset?.set(0, 0, 0);
    if (typeof controls._scale === 'number') controls._scale = 1;
  };

  const dropAtCentre = (): void => {
    if (dropping || ignoreTap?.()) return;
    stopGlide();
    if (browse) {
      pick(centre());
      return;
    }
    landedRef.current = false;
    setDropping(true);
  };
  // Called with the latest props when the pin lands, not those of the moment it was dropped.
  const landRef = useRef<() => void>(() => undefined);
  landRef.current = () => {
    landedRef.current = true;
    setHandingOver(true);
    pick(centre());
  };
  useEffect(() => {
    if (!dropping) return undefined;
    let off = false;
    let timer: number | undefined;
    let stopSound = (): void => undefined;
    // The tap, and then the answer, are timed by the fall itself, from when the browser started it: on its own clock it
    // would run ahead of a fall that starts late. Without one (reduced motion) the pin is down from the start.
    const fall = fallRef.current?.getAnimations().find((a) => (a as CSSAnimation).animationName === 'pin-falls');
    const begin = (): void => {
      if (off) return;
      const from = Number(fall?.startTime ?? performance.now());
      stopSound = playDrop(fall ? from + DROP.fall : from);
      timer = window.setTimeout(() => landRef.current(), from + DROP.fall + DROP.settle - performance.now());
    };
    if (fall) void fall.ready.then(begin, () => undefined);
    else begin();
    // Any other button (Hint, Back, Skip) is a change of mind too.
    const onClick = (event: Event): void => {
      const control = (event.target as Element | null)?.closest?.('button, a, summary');
      if (control && !control.classList.contains('drop-pin')) setDropping(false);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      off = true;
      window.clearTimeout(timer);
      document.removeEventListener('click', onClick, true);
      stopSound();
    };
  }, [dropping]);
  // The globe takes a frame or two to draw its own pin where the other fell, and then sets off for the answer: the one
  // that fell goes as soon as the globe's is there, so the pin neither blinks nor shows twice (two seconds, should it
  // never come). After a right answer the globe draws none, and the one that fell fades (.gone).
  useEffect(() => {
    if (!handingOver) return undefined;
    const coming = Boolean(reveal) && showPin;
    const until = performance.now() + (coming ? 2_000 : 400);
    let frame = 0;
    const look = (): void => {
      if ((coming && pinHost.isConnected) || performance.now() > until) setHandingOver(false);
      else frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [handingOver, reveal, showPin, pinHost]);
  // The pin has landed and the round has it: that is the answer.
  useEffect(() => {
    if (!guess || !landedRef.current) return;
    landedRef.current = false;
    onSubmitRequest?.();
    setDropping(false);
  }, [guess, onSubmitRequest]);
  // Answered some other way (Skip, the Daily's clock, another tab).
  useEffect(() => {
    if (!reveal) return;
    landedRef.current = false;
    setDropping(false);
  }, [reveal]);

  const onSurfaceClick = (coords: { lat: number; lng: number }): void => {
    if (flyingRef.current) {
      skipFlight();
      return;
    }
    if (crosshair) return;
    pick(coords, globeRef.current ? kmPerPixel(globeRef.current) * FINGER_PX : undefined);
    // The pin is where the player put it: Enter sends it, rather than dropping another at the centre.
    movedSinceDropRef.current = false;
  };

  // --- Reveal: fly to the answer, draw the arc, burst a ring --------------------------------------
  const flightTarget = useRef<{ lat: number; lng: number; altitude: number; lift: number } | null>(null);
  const flightTimer = useRef<number | undefined>(undefined);
  const stopSlide = useRef<() => void>(() => undefined);
  const slide = useCallback((to: number, ms: number) => {
    stopSlide.current();
    if (globeRef.current) stopSlide.current = slideUp(globeRef.current, to, ms);
  }, []);
  useEffect(() => () => stopSlide.current(), []);
  const skipFlight = (): void => {
    if (!flyingRef.current || !flightTarget.current) return;
    globeRef.current?.pointOfView(flightTarget.current, 0);
    slide(flightTarget.current.lift, 0);
    flyingRef.current = false;
    window.clearTimeout(flightTimer.current);
  };

  useEffect(() => {
    // The next question starts from the right answer just shown, at the player's own zoom (WM, 15 Dec 2026): it
    // used to swing back to where their pin was. Learn keeps its own view.
    if (reveal && !browse) lastView = { lat: clamp(reveal.targetPoint.lat, -85, 85), lng: wrapLng(reveal.targetPoint.lng), altitude: lastView.altitude };
    const globe = globeRef.current;
    if (!reveal || !globe || !ready) return undefined;
    // Next and the feedback card lie over the map's foot: the globe slides up to the middle of what is still in view,
    // so neither the answer nor the pin is left under the card. Where that is little (an iPhone SE), it is seen from
    // further back, so that both still fit.
    const frame = frameRef.current;
    const inView = browse ? 1 : shareInView(frame);
    const back = Math.max(1, 0.6 / inView);
    let view = { ...reveal.targetPoint, altitude: altitudeFor(reveal.target.areaKm2.value) * back, lift: (1 - inView) / 2 };
    if (guess) {
      const [dLat, dLng] = [guess.lat - view.lat, wrapLng(guess.lng - view.lng)];
      const both = {
        ...view,
        lat: view.lat + dLat / 2,
        lng: wrapLng(view.lng + dLng / 2),
        altitude: clamp(Math.max(view.altitude, Math.hypot(dLat * back, dLng) / 28), 0.3, inView < 1 ? MAX_ALTITUDE : 2.4),
      };
      // The pin stands up from its place: on a small phone its head could be cut off, or the answer lost under the card.
      const { minLat: south, maxLat: north } = mainPartBounds(reveal.target.geometry);
      const place = { ...reveal.targetPoint, south, north };
      const shown = showPin && frame ? showBoth(guess, place, both, { ...heightInView(frame), head: PIN_HEAD }) : both;
      // Frame both the guess and the answer when they are far apart, but not when they are half a world apart: the
      // midpoint would leave both on the globe's rim, so the answer itself is centred instead. So it is if they don't fit.
      const farSide = Math.hypot(dLat, dLng) > 80;
      view = shown && !farSide ? shown : { ...view, altitude: Math.max(view.altitude, 1.6) };
    }
    flightTarget.current = view;
    const duration = reducedMotion ? 0 : FLY_MS;
    flyingRef.current = duration > 0;
    const { lift, ...target } = view;
    globe.pointOfView(target, duration);
    slide(lift, duration);
    flightTimer.current = window.setTimeout(() => {
      flyingRef.current = false;
    }, duration);
    return () => window.clearTimeout(flightTimer.current);
  }, [reveal, guess, showPin, reducedMotion, ready, browse, slide]);

  // Next question: the player's zoom again, over the last right answer (see the reveal above).
  useEffect(() => {
    if (!reveal) flyingRef.current = false; // Next was pressed before the fly-to ended
    if (!reveal && globeRef.current) {
      globeRef.current.pointOfView(startView(), reducedMotion ? 0 : 600);
      slide(0, reducedMotion ? 0 : 600);
    }
  }, [reveal, reducedMotion, slide, startView]);

  // --- Keyboard: arrows rotate, +/− zoom, Enter drops a pin at the reticle (or sends a clicked one) --
  // Each key steps from the previous key's target, not from the camera mid-animation; otherwise fast
  // presses (or a held key) all start from nearly the same place and collapse into one small step.
  const keyView = useRef<{ lat: number; lng: number; altitude: number } | null>(null);
  const keyAt = useRef(0);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Enter works even before the globe has rendered: the reticle is the player's last view.
    if (event.key === 'Enter') {
      event.preventDefault();
      if (reveal && !browse) return;
      if (!browse && guess && !movedSinceDropRef.current) onSubmitRequest?.();
      else {
        setKeyboardActive(true); // the reticle shows where
        dropAtCentre();
      }
      return;
    }
    const globe = globeRef.current;
    if (!globe) return;
    const now = performance.now();
    const pov = now - keyAt.current < 500 && keyView.current ? keyView.current : globe.pointOfView();
    const step = clamp(pov.altitude * 6, 0.4, 20);
    let next: { lat?: number; lng?: number; altitude?: number } | null;
    switch (event.key) {
      case 'ArrowUp':
        next = { lat: clamp(pov.lat + step, -85, 85) };
        break;
      case 'ArrowDown':
        next = { lat: clamp(pov.lat - step, -85, 85) };
        break;
      case 'ArrowLeft':
        next = { lng: wrapLng(pov.lng - step) };
        break;
      case 'ArrowRight':
        next = { lng: wrapLng(pov.lng + step) };
        break;
      case '+':
      case '=':
        next = { altitude: clamp(pov.altitude * 0.75, MIN_ALTITUDE, MAX_ALTITUDE) };
        break;
      case '-':
      case '_':
        next = { altitude: clamp(pov.altitude / 0.75, MIN_ALTITUDE, MAX_ALTITUDE) };
        break;
      default:
        return;
    }
    event.preventDefault();
    setKeyboardActive(true);
    // A key turns the globe away from the pin, and calls off a drop.
    movedSinceDropRef.current = true;
    setDropping(false);
    keyView.current = { lat: pov.lat, lng: pov.lng, altitude: pov.altitude, ...next };
    keyAt.current = now;
    globe.pointOfView(keyView.current, reducedMotion ? 0 : 200);
  };

  const showReticle = (crosshair || keyboardActive) && (!reveal || browse);
  const elements = useMemo(() => (guess && showPin ? [...capitalDots, { ...guess, pin: true }] : capitalDots), [capitalDots, guess, showPin]);
  const element = useCallback((d: object): HTMLElement => ('pin' in d ? pinHost : capitalElement(d)), [pinHost]);

  return (
    <div className="globe-surface">
      <div
        className="globe-canvas"
        ref={frameRef}
        style={{ height, '--fall': `${DROP.fall}ms` } as CSSProperties}
        role="application"
        aria-roledescription="globe"
        aria-label={`${ariaLabel} Arrow keys turn the globe, plus and minus zoom, ${browse ? 'Enter chooses the place at the centre.' : 'Enter drops a pin at the centre and submits it.'}`}
        aria-describedby="globe-pin-status"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onWheel={() => crosshair && setDropping(false)}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) setKeyboardActive(true);
        }}
        onBlur={() => setKeyboardActive(false)}
      >
        {width > 0 && land ? (
          <Globe
            ref={globeRef}
            width={width}
            height={tall}
            backgroundColor="rgba(0,0,0,0)"
            globeMaterial={globeMaterial}
            showAtmosphere
            atmosphereColor={COLOURS.atmosphere}
            atmosphereAltitude={0.16}
            onGlobeReady={onGlobeReady}
            onGlobeClick={(coords) => onSurfaceClick(coords)}
            // A press within a few pixels of a small place's circle is the circle's, to the library, not the globe's: left
            // unanswered it did nothing, in a band along every circle (found 27 Dec 2026). It is a press on the map there.
            onPathClick={(_path, _event, coords) => onSurfaceClick(coords)}
            onZoom={onZoom}
            // No draw-in (WM, 9 Dec 2026): three-globe grows each new circle over pathTransitionDuration
            // (1 s by default), and on opening the circles drew themselves in, distracting in Learn. The
            // durations come first and the circles only once the globe is ready, so they're never tweened.
            pathTransitionDuration={0}
            pathsData={ready ? markers : NO_MARKERS}
            pathPoints={(d) => (d as Circle).ring}
            pathPointLat="lat"
            pathPointLng="lng"
            pathPointAlt={(point: object) => (point as { alt?: number }).alt ?? SEA_RING_ALTITUDE}
            // The answer's own circle turns the answer colour on reveal: a tiny place can't show as a filled shape.
            pathColor={(d: object) => {
              const { id, over } = d as Circle;
              if (id === targetId) return COLOURS.target;
              if (!over) return COLOURS.marker;
              // Dark on land, light on the sea, and on the chosen place or the answer the colour its edge has.
              const colours = over.map((place) => (!place ? COLOURS.marker : place === targetId ? COLOURS.onTarget : COLOURS.border));
              // One for each point, and the last again: the library counts one more point than there are.
              return colours.every((colour) => colour === colours[0]) ? colours[0] : [...colours, colours[colours.length - 1]];
            }}
            pathStroke={(d: object) => ((d as Circle).id === targetId ? 3 : null)}
            arcsData={reveal && guess && showGuessOnReveal(reveal, browse) ? [{ start: guess, end: reveal.targetPoint }] : []}
            arcStartLat={(d) => (d as { start: Point }).start.lat}
            arcStartLng={(d) => (d as { start: Point }).start.lng}
            arcEndLat={(d) => (d as { end: Point }).end.lat}
            arcEndLng={(d) => (d as { end: Point }).end.lng}
            arcColor={() => COLOURS.arc}
            arcStroke={0.6}
            arcDashLength={reducedMotion ? 1 : 0.5}
            arcDashGap={reducedMotion ? 0 : 0.15}
            arcDashAnimateTime={reducedMotion ? 0 : 1400}
            htmlElementsData={elements}
            htmlLat="lat"
            htmlLng="lng"
            // Each dot at the height of the land under it: the chosen capital on its raised place, the others on the land.
            // All at the raised height, a dot over ordinary land slid off its city as the globe turned, more the closer
            // the zoom (WM, 21 Dec 2026).
            htmlAltitude={(d: object) => ((d as { name?: string }).name ? RAISED_ALTITUDE : LAND_ALTITUDE)}
            htmlElement={element}
            htmlTransitionDuration={0}
            ringsData={reveal && !reducedMotion ? [reveal.targetPoint] : []}
            ringLat="lat"
            ringLng="lng"
            ringColor={() => (t: number) => `rgba(${RING_RGB}, ${1 - t})`}
            ringMaxRadius={Math.max(0.4, 4 * ringScale)}
            ringPropagationSpeed={3}
            ringRepeatPeriod={900}
          />
        ) : (
          <p className="globe-loading">Loading the globe…</p>
        )}
        {showReticle ? <span className={dropping ? 'globe-reticle dropped' : 'globe-reticle'} aria-hidden="true" /> : null}
        {dropping || handingOver ? (
          <span className={reveal && !showPin ? 'pin-fall gone' : 'pin-fall'} aria-hidden="true">
            <PinShadow />
            <span className="pin-path" ref={fallRef}>
              <PinDrawing />
            </span>
          </span>
        ) : null}
        {createPortal(
          <span className={reveal ? 'pin-rest answered' : 'pin-rest'} aria-hidden="true">
            <PinShadow />
            <PinDrawing />
          </span>,
          pinHost,
        )}
      </div>

      {/* Learn has Choose under its globe. In a round the buttons go to the foot of the question (actionsHost), and
          go once the answer is in: Next question takes their place there. */}
      {browse ? (
        crosshair ? (
          <div className="globe-controls">
            <button type="button" className="button secondary drop-pin" onClick={dropAtCentre}>
              {/* The same short label as Drop pin on phones (the long one ran over the links beside it);
                  the full words stay for screen readers. */}
              Choose<span className="phone-sr-only"> the place</span>
            </button>
          </div>
        ) : (
          <div className="globe-controls" />
        )
      ) : reveal || !actionsHost ? null : (
        createPortal(
          <>
            {onSkip ? (
              <button type="button" className="button secondary skip" onClick={onSkip}>
                Skip
              </button>
            ) : null}
            {crosshair ? (
              // Drop pin is the answer once the pin lands: there is no Submit (WM, 16 Dec 2026; see `dropping`).
              // Claret from the start (WM, 13 Dec 2026): a pin question has a main button like any other.
              <button type="button" className="button primary drop-pin" onClick={dropAtCentre}>
                {/* Short on phones (it wrapped to three lines); the full name stays for screen readers. */}
                Drop pin<span className="phone-sr-only"> at the centre</span>
              </button>
            ) : (
              // With a mouse: a click places the pin, another moves it, and this sends it.
              <button type="button" className="button primary drop-pin" onClick={onSubmitRequest}>
                Submit
              </button>
            )}
          </>,
          actionsHost,
        )
      )}
      <p id="globe-pin-status" className="sr-only" aria-live="polite">
        {[dropping ? 'Dropping the pin. Move the globe to call it off.' : reticleText, pinDescription].filter(Boolean).join(' ')}
      </p>
    </div>
  );
};

export default Globe3D;
