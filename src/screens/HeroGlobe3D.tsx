// Slowly rotating 3D globe for Home (lazy chunk). It never takes focus and has no handlers of its own: HeroGlobe.tsx
// reads the hand on the box round it and tells this globe what to do through `driver` (held, turned, let go with a
// push, turned to a place, brought nearer), and hears from it where it faces. It stops turning by itself once a region is chosen, and
// stops drawing while the page is hidden. Drawn with three.js directly (heroGlobeScene.ts), so Home doesn't load the
// globe library.
import { MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import { nearestWithin, shortWay, turnMs } from '../engine/globeTurn';
import type { LandBuffers } from '../surfaces/landBuild';
import { token } from '../ui/theme';
import { Point } from '../types';
import type { PlaceMark } from './frontPlaces';
import type { GlobeDriver, HeroRing } from './HeroGlobe';
import { ALTITUDE, GlobeMotion, GlobeView, HeroGlobeScene, LIT_ALTITUDE, litAltitude } from './heroGlobeScene';

type View = { centre: [number, number]; chosen: boolean };

const HeroGlobe3D = ({
  land,
  centre,
  ring,
  highlight,
  chosen,
  sun,
  places,
  size,
  onError,
  front,
  driver,
  onFacing,
  opensAt,
  waiting,
}: {
  land: LandBuffers;
  centre: [number, number];
  ring: HeroRing | null;
  highlight: ReadonlySet<string>;
  /** A region is chosen: hold still on it. */
  chosen: boolean;
  /** Home's globe: the place the sun is over now, so the other half is drawn as night. */
  sun: Point | null;
  /** Home, after the Daily: the day's places, each marked where it is in the colour of its answer's band. */
  places: readonly PlaceMark[] | null;
  size: number;
  onError: () => void;
  /** The place in front (its number in `places`), drawn larger; or null. */
  front: number | null;
  /** How this globe answers to the hand, while it is the one drawn. */
  driver: MutableRefObject<GlobeDriver | null>;
  /** Told where it faces and what it is doing, whenever either changes. */
  onFacing: (view: GlobeView, motion: GlobeMotion, speed: number) => void;
  /** Where the globe drawn before this one was left facing: this one opens there. */
  opensAt: MutableRefObject<GlobeView | null>;
  /** The warm-up's answer is showing: it doesn't turn by itself. */
  waiting: boolean;
}) => {
  const colours = useMemo(
    () => ({
      ocean: token('--color-ocean', '#1d2b3a'),
      land: token('--color-land', '#f2dfce'),
      context: token('--color-context-land', '#a89a8d'),
      line: token('--color-land-line', 'rgba(29,43,58,0.85)'),
      atmosphere: token('--color-atmosphere', '#f6c9a8'),
      ring: token('--color-on-ocean', '#fff1e5'),
      lit: token('--color-target', '#990f3d'),
      // A day's place: its answer's band and that band's ink for its edge, as the flat globe's have (.hero-place).
      marks: {
        great: { fill: token('--color-band-great', '#d4a72c'), edge: token('--color-band-great-ink', '#1d1a18') },
        good: { fill: token('--color-band-good', '#b9bec4'), edge: token('--color-band-good-ink', '#1d1a18') },
        close: { fill: token('--color-band-close', '#b0703a'), edge: token('--color-band-close-ink', '#1a0e05') },
        miss: { fill: token('--color-surface', '#fff7ef'), edge: token('--color-ink', '#33302e') },
      },
      night: token('--color-night', '#070c14'),
      nightOpacity: Number(token('--night-opacity', '0.65')) || 0.65,
    }),
    [],
  );
  const host = useRef<HTMLDivElement | null>(null);
  const [globe, setGlobe] = useState<HeroGlobeScene | null>(null);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const latest = useRef<View>({ centre, chosen });
  latest.current = { centre, chosen };
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const sunRef = useRef(sun);
  sunRef.current = sun;
  const placesRef = useRef(places);
  placesRef.current = places;
  const facingRef = useRef(onFacing);
  facingRef.current = onFacing;
  // Lit or not is settled when the globe is made: Home's is, and no other screen has one.
  const [lit] = useState(sun !== null);
  const altitude = lit ? LIT_ALTITUDE : ALTITUDE;
  /** The view the scene was last turned to. */
  const shown = useRef<View | null>(null);

  // One scene per mount; it opens on the current centre, spinning unless a region is chosen.
  useEffect(() => {
    let scene: HeroGlobeScene;
    try {
      scene = new HeroGlobeScene(land, colours, lit);
    } catch {
      errorRef.current();
      return undefined;
    }
    const canvas = scene.canvas;
    const onContextLost = (): void => errorRef.current();
    canvas.addEventListener('webglcontextlost', onContextLost);
    host.current?.appendChild(canvas);
    const view = latest.current;
    const left = opensAt.current;
    scene.pointOfView(left && lit ? { lng: left.lng, lat: left.lat, altitude: litAltitude(left.near) } : { lng: view.centre[0], lat: view.centre[1], altitude }, 0);
    scene.setSpin(!view.chosen);
    scene.onTurn = (at, motion, speed) => facingRef.current(at, motion, speed);
    const mine: GlobeDriver = {
      dragDegrees: () => scene.dragDegrees(sizeRef.current),
      grab: () => scene.grab(),
      turnBy: (east, north) => scene.turnBy(east, north),
      letGo: (east, north, push) => scene.letGo(east, north, push),
      free: () => scene.free(),
      turnTo: (to, ms) => scene.turnTo(to, ms ?? turnMs(shortWay(scene.facing(), to.lng))),
      stepBack: () => scene.stepBack(),
      lens: () => scene.lens(sizeRef.current),
      markAt: (x, y) => nearestWithin(scene.placePoints(sizeRef.current), x, y),
      pick: (x, y) => scene.pick(x, y, sizeRef.current, sizeRef.current),
    };
    driver.current = mine;
    // Before its first picture is drawn (setSize draws one), so the globe is never seen lit all over.
    if (sunRef.current) scene.setSun(sunRef.current);
    if (placesRef.current) scene.setPlaces(placesRef.current);
    scene.setSize(sizeRef.current);
    shown.current = view;
    setGlobe(scene);
    // No drawing while the page is hidden (battery).
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') scene.stop();
      else scene.start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (document.visibilityState !== 'hidden') scene.start();
    return () => {
      if (driver.current === mine) driver.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.remove();
      scene.dispose();
      setGlobe(null);
    };
  }, [land, colours, lit, altitude, driver, opensAt]);

  useEffect(() => globe?.setSize(size), [globe, size]);
  useEffect(() => globe?.recolour(highlight), [globe, highlight]);
  const sunLat = sun?.lat;
  const sunLng = sun?.lng;
  useEffect(() => {
    if (globe && sunLat !== undefined && sunLng !== undefined) globe.setSun({ lat: sunLat, lng: sunLng });
  }, [globe, sunLat, sunLng]);
  useEffect(() => globe?.setPlaces(places ?? []), [globe, places]);
  useEffect(() => globe?.setFront(front), [globe, front]);
  useEffect(() => globe?.setWaiting(waiting), [globe, waiting]);
  const ringLat = ring?.point.lat;
  const ringLng = ring?.point.lng;
  useEffect(() => globe?.setMarker(ringLat === undefined || ringLng === undefined ? null : { lat: ringLat, lng: ringLng }), [globe, ringLat, ringLng]);

  // Turn to a new centre (0.9 s), as when the day's places come; no idle spin while a region is chosen.
  useEffect(() => {
    if (!globe) return;
    const was = shown.current;
    if (was && was.centre === centre && was.chosen === chosen) return;
    shown.current = { centre, chosen };
    globe.pointOfView({ lng: centre[0], lat: centre[1], altitude }, 900);
    globe.setSpin(!chosen);
  }, [globe, centre, chosen, altitude]);

  return <div className="hero-globe-3d" ref={host} />;
};

export default HeroGlobe3D;
