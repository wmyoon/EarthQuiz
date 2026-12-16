// The 3D globe surface (lazy chunk: three.js never loads for the 2D modes or the first paint).
//
// Fairness rules this file keeps:
// - picks are a raycast to latitude/longitude; scoring happens elsewhere on the detailed geometry;
// - the camera never starts near the target: it keeps wherever the player left it;
// - nothing about the target is drawn until `reveal` is set;
// - on touch screens the default is a crosshair: rotate the globe under a fixed reticle and press
//   "Drop pin", so small countries don't depend on finger size.
import { KeyboardEvent, MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial, type PerspectiveCamera } from 'three';
import { unitAtPoint } from '../engine/questions';
import { shortEnglishName } from '../lib/strings';
import { Point } from '../types';
import { prefersReducedMotion } from './capability';
import { useOverflowTrim } from './fitScreen';
import { landParts, sliceLandBuffers } from './landBuild';
import { LAND_RESOLUTION, loadQuestionLand, sharpenLand, WorldLand } from './landLoader';
import { LAND_ALTITUDE, LandLayer, RAISED_ALTITUDE, useSceneObject } from './landMesh';
import { describePosition } from './describe';
import { DROP_MS, play } from '../ui/sound';
import { token } from '../ui/theme';
import { FallbackReason, showGuessOnReveal, SurfaceProps } from './types';
import { appWidth } from '../ui/column';
import { recordOpen } from '../beta/records';
import { markerRing, scopeMarkers } from '../lib/smallPlaces';

// Colours come from the design tokens (light or dark theme), read once per mount.
const readColours = () => ({
  ocean: token('--color-ocean', '#1d2b3a'),
  land: token('--color-land', '#f2dfce'),
  context: token('--color-context-land', '#a89a8d'),
  border: token('--color-land-line', 'rgba(29, 43, 58, 0.85)'),
  target: token('--color-target', '#990f3d'),
  atmosphere: token('--color-atmosphere', '#f6c9a8'),
  pin: token('--color-pin', '#0f5499'),
  pinHalo: token('--color-pin-halo', 'rgba(15, 24, 34, 0.9)'),
  pinHaloLight: token('--color-pin-halo-light', '#fff1e5'),
  arc: token('--color-on-ocean', '#fff1e5'),
  marker: token('--color-small-place', 'rgba(255, 241, 229, 0.75)'),
});
const RING_RGB = '153, 15, 61';

const MIN_ALTITUDE = 0.12;
const MAX_ALTITUDE = 3.2;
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
const usesCoarsePointer = (): boolean => Boolean(window.matchMedia?.('(pointer: coarse)').matches);

/**
 * The pin is drawn in degrees on the globe, so a fixed size would cover a whole country once you zoom
 * in (WM, 7 Dec 2026). Its size follows the camera instead: the same size on screen at every zoom, as
 * at the starting view. Smallest at full zoom, where it is still a few pixels across.
 */
const PIN_REF_ALTITUDE = 2.2;
const pinScaleFor = (altitude: number): number => clamp(altitude / PIN_REF_ALTITUDE, 0.04, 1.5);

/**
 * Close in, the ground follows the finger: the library turns the globe about twice as far as the finger goes, which
 * suits spinning the whole world but overshoots when a country fills the view (WM, 16 Dec 2026: movement at full
 * zoom was unreliable). Exact from FOLLOW_BELOW down, the library's own from SPIN_ABOVE up, blended between.
 */
const FOLLOW_BELOW = 0.35;
const SPIN_ABOVE = 1.1;
const SPIN = 0.3; // the library's rotateSpeed per unit of altitude
const followAt = (altitude: number): number => clamp((SPIN_ABOVE - altitude) / (SPIN_ABOVE - FOLLOW_BELOW), 0, 1);

/** Altitude that frames a place of this area (km²) after the fly-to. */
const altitudeFor = (areaKm2: number): number => clamp(Math.sqrt(Math.max(areaKm2, 1)) / 1800, 0.25, 1.6);

type Props = SurfaceProps & { onFallback: (reason: FallbackReason) => void };

const NO_MARKERS: object[] = [];

/** The help fold, opened by hand (on a larger screen it starts open, which isn't recorded). Before the fold toggles. */
const globeHelp = (event: MouseEvent<HTMLElement>): void => {
  if (!event.currentTarget.closest('details')?.open) recordOpen('globe');
};

const Globe3D = ({ units, contextGeometries, guess, onGuess, reveal, onSubmitRequest, ignoreTap, onSkip, ariaLabel, pinDescription, helpText, browse = false, onFallback, maxHeight, onPinMethod }: Props) => {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [world, setWorld] = useState<WorldLand | null>(null);
  const [width, setWidth] = useState(0);
  const [crosshair, setCrosshair] = useState(() => !browse && usesCoarsePointer());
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
  const [pinScale, setPinScale] = useState(() => pinScaleFor(lastView.altitude));
  // Circles around the small places (all of them, every question), so the Maldives can be found.
  const markers = useMemo(() => scopeMarkers(units).map((m) => ({ id: m.id, ring: markerRing(m) })), [units]);
  const flyingRef = useRef(false);
  const movedSinceDropRef = useRef(true);
  // A finger or mouse is on the globe (between the controls' start and end). Only a move while it is, the
  // mouse's wheel or a key calls off a drop: the glide after a swipe never does (WM, 7 Dec 2026).
  const touchingRef = useRef(false);
  // Drop pin was pressed and the pin is on its way down: once it lands it is the answer, with no Submit, and moving
  // the globe before then calls it off, leaving no mark (WM, 16 Dec 2026).
  const [dropping, setDropping] = useState(false);
  const landedRef = useRef(false);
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

  // Responsive square-ish canvas; the height is fixed per width so results never shift the layout.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // As tall as the screen allows with the question and the controls under it still in view (Phase 3d).
  // 315 px is kept for the round bar, the question, the Drop pin row, the help fold and Quit round, so
  // the whole question fits a 375×548 phone without scrolling (WM, 8 Dec 2026; was 300, and Quit round
  // sat 25 px below the screen; before that 390).
  const [screenH, setScreenH] = useState(() => window.visualViewport?.height ?? window.innerHeight);
  useEffect(() => {
    const onResize = (): void => setScreenH(window.visualViewport?.height ?? window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // Less any overflow a two-line question causes (fitScreen.ts); held still once the answer shows.
  const trim = useOverflowTrim(!maxHeight && !browse && !reveal && appWidth() <= 600);
  const height = Math.round(
    maxHeight ? clamp(Math.min(width, maxHeight), 140, 560) : clamp(Math.min(width, screenH - 315 - trim), Math.max(180, 220 - trim), 560),
  );

  // All the land as one mesh (its buffers are shared with the other globes); the answer, once revealed, is
  // a second small mesh lifted out of the map in the answer colour. It is cut from the land on screen, so the two
  // match, and the page isn't held up filling it in again.
  const land = useMemo(() => (world ? new LandLayer(world.buffers, () => COLOURS.land, COLOURS.border) : null), [world, COLOURS]);
  useEffect(() => () => land?.dispose(), [land]);
  const targetId = reveal?.target.id;
  useEffect(() => {
    land?.recolour((id, context) => (id === targetId ? COLOURS.target : context ? COLOURS.context : COLOURS.land));
  }, [land, targetId, COLOURS]);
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

  // Restore the player's last view once the globe exists. Until then, view changes are the library's own
  // starting camera (altitude 2.5), not the player's, so they mustn't overwrite the saved view.
  const readyRef = useRef(false);
  const onGlobeReady = useCallback(() => {
    const globe = globeRef.current;
    if (!globe) return;
    globe.pointOfView(lastView, 0);
    readyRef.current = true;
    setReady(true);
    const controls = globe.controls();
    controls.enableDamping = !reducedMotion;
    controls.addEventListener('start', () => {
      touchingRef.current = true;
    });
    // How fast a drag turns the globe, after the library has set its own (see FOLLOW_BELOW).
    const fov = (globe.camera() as PerspectiveCamera).fov;
    const setSpeed = (): void => {
      const { altitude } = globe.pointOfView();
      const follow = followAt(altitude);
      // At this speed the ground at the centre keeps pace with the finger.
      const exact = Math.tan((fov * Math.PI) / 360) / Math.PI;
      controls.rotateSpeed = altitude * (SPIN + (exact - SPIN) * follow);
      controls.dampingFactor = 0.1 + 0.1 * follow; // and less glide
    };
    controls.addEventListener('change', setSpeed);
    setSpeed();
    // Away from the equator a degree of longitude is a shorter distance, so a sideways drag turns further. A private
    // method of three's: if a version renames it, sideways drags there are just slower.
    const turnable = controls as unknown as { _rotateLeft?: (angle: number) => void };
    const rotateLeft = turnable._rotateLeft;
    if (rotateLeft) {
      turnable._rotateLeft = (angle) => {
        const { lat, altitude } = globe.pointOfView();
        const stretch = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
        rotateLeft.call(controls, angle * (1 + (stretch - 1) * followAt(altitude)));
      };
    }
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
  }, [onFallback, reducedMotion]);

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
      // Learn: naming places is the point, and nothing is being scored.
      const unit = unitAtPoint(point, units);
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
      // Resize the pin only on a real change of zoom (each resize rebuilds three small meshes).
      const scale = pinScaleFor(pov.altitude);
      setPinScale((current) => (Math.abs(scale / current - 1) > 0.06 ? scale : current));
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

  const pick = (point: Point): void => {
    if (reveal && !browse) return;
    onGuess({ lat: point.lat, lng: wrapLng(point.lng) });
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
    pick(centre());
  };
  useEffect(() => {
    if (!dropping) return undefined;
    const stopSound = play('drop');
    const timer = window.setTimeout(() => landRef.current(), DROP_MS);
    // Any other button (Hint, Back, Skip) is a change of mind too.
    const onClick = (event: Event): void => {
      const control = (event.target as Element | null)?.closest?.('button, a, summary');
      if (control && !control.classList.contains('drop-pin')) setDropping(false);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('click', onClick, true);
      stopSound();
    };
  }, [dropping]);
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
    pick(coords);
    // The pin is where the player put it: Enter sends it, rather than dropping another at the centre.
    movedSinceDropRef.current = false;
  };

  // --- Reveal: fly to the answer, draw the arc, burst a ring --------------------------------------
  const flightTarget = useRef<{ lat: number; lng: number; altitude: number } | null>(null);
  const flightTimer = useRef<number | undefined>(undefined);
  const skipFlight = (): void => {
    if (!flyingRef.current || !flightTarget.current) return;
    globeRef.current?.pointOfView(flightTarget.current, 0);
    flyingRef.current = false;
    window.clearTimeout(flightTimer.current);
  };

  useEffect(() => {
    // The next question starts from the right answer just shown, at the player's own zoom (WM, 15 Dec 2026): it
    // used to swing back to where their pin was. Learn keeps its own view.
    if (reveal && !browse) lastView = { lat: clamp(reveal.targetPoint.lat, -85, 85), lng: wrapLng(reveal.targetPoint.lng), altitude: lastView.altitude };
    const globe = globeRef.current;
    if (!reveal || !globe || !ready) return undefined;
    const target = { ...reveal.targetPoint, altitude: altitudeFor(reveal.target.areaKm2.value) };
    // Frame both the guess and the answer when they are far apart, but not when they are half a world
    // apart: the midpoint would leave both on the globe's rim, so the answer itself is centred instead.
    const farSide = guess ? Math.hypot(guess.lat - reveal.targetPoint.lat, wrapLng(guess.lng - reveal.targetPoint.lng)) > 80 : false;
    if (guess && farSide) {
      target.altitude = Math.max(target.altitude, 1.6);
    } else if (guess) {
      const dLat = Math.abs(guess.lat - target.lat);
      const dLng = Math.abs(wrapLng(guess.lng - target.lng));
      target.altitude = clamp(Math.max(target.altitude, Math.hypot(dLat, dLng) / 28), 0.3, 2.4);
      target.lat = (guess.lat + target.lat) / 2;
      target.lng = wrapLng(target.lng + wrapLng(guess.lng - target.lng) / 2);
    }
    // On a phone, Next and the feedback card lie over the map's lower third: aim at the middle of what is
    // still in view, not of the whole frame, so the answer isn't pushed against the top edge and the pin
    // isn't left under the card. (The view's half-height is about 27° per unit of altitude.)
    if (!browse && appWidth() <= 600) {
      target.lat = clamp(target.lat - 9 * target.altitude, -80, 80);
    }
    flightTarget.current = target;
    const duration = reducedMotion ? 0 : FLY_MS;
    flyingRef.current = duration > 0;
    globe.pointOfView(target, duration);
    flightTimer.current = window.setTimeout(() => {
      flyingRef.current = false;
    }, duration);
    return () => window.clearTimeout(flightTimer.current);
  }, [reveal, guess, reducedMotion, ready, browse]);

  // Next question: the player's zoom again, over the last right answer (see the reveal above).
  useEffect(() => {
    if (!reveal) flyingRef.current = false; // Next was pressed before the fly-to ended
    if (!reveal && globeRef.current) {
      globeRef.current.pointOfView(lastView, reducedMotion ? 0 : 600);
    }
  }, [reveal, reducedMotion]);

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

  return (
    <div className="globe-surface" ref={wrapRef}>
      <div
        className="globe-canvas"
        style={{ height }}
        role="application"
        aria-roledescription="globe"
        aria-label={`${ariaLabel} Arrow keys turn the globe, plus and minus zoom, ${browse ? 'Enter chooses the place at the centre.' : 'Enter drops a pin at the centre and Enter again submits.'}`}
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
            height={height}
            backgroundColor="rgba(0,0,0,0)"
            globeMaterial={globeMaterial}
            showAtmosphere
            atmosphereColor={COLOURS.atmosphere}
            atmosphereAltitude={0.16}
            onGlobeReady={onGlobeReady}
            onGlobeClick={(coords) => onSurfaceClick(coords)}
            onZoom={onZoom}
            // The pin over two wider, shorter halos, dark then light: one always stands out, on land or on
            // the ocean, in either theme (R13-2, R14-1).
            pointsData={guess && showGuessOnReveal(reveal, browse) ? [{ ...guess, halo: 'light' }, { ...guess, halo: 'dark' }, guess] : []}
            pointLat="lat"
            pointLng="lng"
            pointColor={(d) => {
              const halo = (d as { halo?: string }).halo;
              return halo === 'light' ? COLOURS.pinHaloLight : halo === 'dark' ? COLOURS.pinHalo : COLOURS.pin;
            }}
            pointAltitude={(d) => {
              const halo = (d as { halo?: string }).halo;
              // It stands on the land (on the raised answer, once shown), not on the sea under it: scaled down for a
              // close zoom, the whole pin was lower than the land and hidden by it (WM, 16 Dec 2026).
              return (reveal ? RAISED_ALTITUDE : LAND_ALTITUDE) + (halo === 'light' ? 0.03 : halo === 'dark' ? 0.034 : 0.04) * pinScale;
            }}
            pointRadius={(d) => {
              const halo = (d as { halo?: string }).halo;
              // Wide enough that perspective never uncovers the pin's rim (R15-3); scaled to the zoom.
              return (halo === 'light' ? 1.45 : halo === 'dark' ? 1.1 : 0.6) * pinScale;
            }}
            // No draw-in (WM, 9 Dec 2026): three-globe grows each new circle over pathTransitionDuration
            // (1 s by default), and on opening the circles drew themselves in, distracting in Learn. The
            // durations come first and the circles only once the globe is ready, so they're never tweened.
            pathTransitionDuration={0}
            pointsTransitionDuration={0}
            pathsData={ready ? markers : NO_MARKERS}
            pathPoints={(d) => (d as { ring: Point[] }).ring}
            pathPointLat="lat"
            pathPointLng="lng"
            pathPointAlt={0.002}
            // The answer's own circle turns the answer colour on reveal: a tiny place can't show as a filled shape.
            pathColor={(d: object) => (reveal && (d as { id: string }).id === reveal.target.id ? COLOURS.target : COLOURS.marker)}
            pathStroke={(d: object) => (reveal && (d as { id: string }).id === reveal.target.id ? 3 : null)}
            onPointClick={(_d, _e, coords) => onSurfaceClick(coords)}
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
            ringsData={reveal && !reducedMotion ? [reveal.targetPoint] : []}
            ringLat="lat"
            ringLng="lng"
            ringColor={() => (t: number) => `rgba(${RING_RGB}, ${1 - t})`}
            ringMaxRadius={Math.max(0.4, 4 * pinScale)}
            ringPropagationSpeed={3}
            ringRepeatPeriod={900}
          />
        ) : (
          <p className="globe-loading">Loading the globe…</p>
        )}
        {showReticle ? <span className={dropping ? 'globe-reticle dropped' : 'globe-reticle'} aria-hidden="true" /> : null}
      </div>

      <div className="globe-controls">
        {onSkip ? (
          <button type="button" className="button secondary skip" style={reveal ? { visibility: 'hidden' } : undefined} onClick={onSkip}>
            Skip
          </button>
        ) : null}
        {crosshair ? (
          // Drop pin is the answer once the pin lands: there is no Submit (WM, 16 Dec 2026; see `dropping`).
          <button
            type="button"
            // Claret from the start in a question (WM, 13 Dec 2026): a pin question has a main button like any other.
            className={`button ${browse ? 'secondary' : 'primary'} drop-pin`}
            // Kept in place (hidden) once the answer is in, so the row below the globe doesn't close up.
            style={reveal && !browse ? { visibility: 'hidden' } : undefined}
            onClick={dropAtCentre}
          >
            {browse ? (
              <>
                {/* The same short label as Drop pin on phones (the long one ran over the links beside it);
                    the full words stay for screen readers. */}
                Choose<span className="phone-sr-only"> the place</span>
              </>
            ) : (
              <>
                {/* Short on phones (it wrapped to three lines); the full name stays for screen readers. */}
                Drop pin<span className="phone-sr-only"> at the centre</span>
              </>
            )}
          </button>
        ) : browse ? null : (
          // With a mouse: a click places the pin, another moves it, and this sends it.
          <button type="button" className="button primary drop-pin" style={reveal ? { visibility: 'hidden' } : undefined} onClick={onSubmitRequest}>
            Submit
          </button>
        )}
      </div>
      {crosshair && !reveal && !browse ? (
        // Folded away on phones, where it pushed Submit off a 667 px screen (Gate 3, R1-4).
        <details className="map-help-fold" open={appWidth() >= 761}>
          <summary onClick={globeHelp}>How to use the globe</summary>
          <p className="map-help">Drag to turn the globe until the reticle is on the place, then press Drop pin. Moving the globe before the pin lands calls it off. Pinch to zoom.</p>
        </details>
      ) : helpText ? (
        // Folded away on phones, where it took a fifth of the screen (Phase 3d); open on larger screens.
        <details className="map-help-fold" open={appWidth() >= 761}>
          <summary onClick={globeHelp}>How to use the globe</summary>
          <p className="map-help">{helpText}</p>
        </details>
      ) : null}
      {/* Other ways to answer, under the help (WM, 13 Dec 2026): the main button has its row to itself. */}
      <div className="globe-controls globe-options">
        {/* In a round a touch screen has the crosshair only: no answers by a tap (WM, 15 Dec 2026). */}
        {browse || !usesCoarsePointer() ? (
          <button type="button" className="mini-button" onClick={() => setCrosshair((value) => !value)} aria-pressed={crosshair}>
            {crosshair ? (browse ? 'Tap to place instead' : 'Click to place instead') : 'Use the crosshair'}
          </button>
        ) : null}
        <button type="button" className="mini-button" onClick={() => onFallback('user')}>
          Use the flat map
        </button>
      </div>
      <p id="globe-pin-status" className="sr-only" aria-live="polite">
        {[dropping ? 'Dropping the pin. Move the globe to call it off.' : reticleText, pinDescription].filter(Boolean).join(' ')}
      </p>
    </div>
  );
};

export default Globe3D;
