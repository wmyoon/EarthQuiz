// Slowly rotating 3D globe for the Play screen (lazy chunk). A tap on land picks a region (Phase 3c);
// the globe never takes focus, drags or scroll gestures, so it can't trap a finger or a keyboard.
// It stops turning once a region is chosen, and stops drawing while the page is hidden.
import { useEffect, useMemo, useRef } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import type { LandBuffers } from '../surfaces/landBuild';
import { LandLayer, useSceneObject } from '../surfaces/landMesh';
import { token } from '../ui/theme';
import { Point } from '../types';
import type { HeroRing } from './HeroGlobe';
import { ALTITUDE } from './heroPerspective';

const HeroGlobe3D = ({
  land: landBuffers,
  centre,
  ring,
  highlight,
  chosen,
  onPick,
  size,
  onError,
  onShown,
}: {
  land: LandBuffers;
  centre: [number, number];
  ring: HeroRing | null;
  highlight: ReadonlySet<string>;
  /** A region is chosen: hold still on it. */
  chosen: boolean;
  onPick?: (point: Point) => void;
  size: number;
  onError: () => void;
  /** Called once the globe, its land included, is on screen (the still can go). */
  onShown?: () => void;
}) => {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const colours = useMemo(
    () => ({
      ocean: token('--color-ocean', '#1d2b3a'),
      land: token('--color-land', '#f2dfce'),
      context: token('--color-context-land', '#a89a8d'),
      line: token('--color-land-line', 'rgba(29,43,58,0.85)'),
      atmosphere: token('--color-atmosphere', '#f6c9a8'),
      ring: token('--color-on-ocean', '#fff1e5'),
      lit: token('--color-target', '#990f3d'),
    }),
    [],
  );
  const material = useMemo(() => new MeshPhongMaterial({ color: colours.ocean, shininess: 4 }), [colours.ocean]);
  // All the land as one mesh (shared with the other globes); only the colours are this globe's own.
  const land = useMemo(() => new LandLayer(landBuffers, () => colours.land, colours.line), [landBuffers, colours]);
  useEffect(() => () => land.dispose(), [land]);
  useEffect(() => {
    land.recolour((id, context) => (context ? colours.context : highlight.has(id) ? colours.lit : colours.land));
  }, [land, highlight, colours]);
  useSceneObject(globeRef, land.group);

  // Turn to the chosen region; stop the idle spin once something is chosen. The latest centre is read
  // through a ref, and the first setup doesn't wait for onGlobeReady: on a fresh load that callback could
  // run before the ref was attached (or with the first render's props), so the globe never spun or turned
  // to a chip (Gate 3, R1-3).
  const latest = useRef({ centre, chosen });
  latest.current = { centre, chosen };
  const ready = useRef(false);
  const apply = (ms: number): boolean => {
    const globe = globeRef.current;
    if (!globe) return false;
    const { centre: [lng, lat], chosen: still } = latest.current;
    globe.pointOfView({ lng, lat, altitude: ALTITUDE }, ms);
    const controls = globe.controls();
    controls.autoRotate = !still;
    controls.autoRotateSpeed = 0.35;
    controls.enableZoom = false;
    controls.enableRotate = false;
    controls.enablePan = false;
    return true;
  };
  const shownRef = useRef(onShown);
  shownRef.current = onShown;
  useEffect(() => {
    let frame = 0;
    const tick = (): void => {
      if (apply(0)) {
        ready.current = true;
        // The land is in the scene by now; two frames later it has been drawn.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => shownRef.current?.());
        });
      } else frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (ready.current) apply(900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centre, chosen]);

  // No drawing while the page is hidden (battery).
  useEffect(() => {
    const onVisibility = (): void => {
      const globe = globeRef.current;
      if (!globe) return;
      if (document.visibilityState === 'hidden') globe.pauseAnimation();
      else globe.resumeAnimation();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onContextLost = (): void => onError();
    const canvas = globeRef.current?.renderer().domElement;
    canvas?.addEventListener('webglcontextlost', onContextLost);
    return () => canvas?.removeEventListener('webglcontextlost', onContextLost);
  }, [onError]);

  return (
    <div
      className="hero-globe-3d"
      onPointerDown={(event) => {
        down.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const start = down.current;
        down.current = null;
        const globe = globeRef.current;
        if (!onPick || !globe || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
        const box = event.currentTarget.getBoundingClientRect();
        const hit = globe.toGlobeCoords(event.clientX - box.left, event.clientY - box.top);
        if (hit) onPick({ lng: hit.lng, lat: hit.lat });
      }}
    >
    <Globe
      ref={globeRef}
      width={size}
      height={size}
      backgroundColor="rgba(0,0,0,0)"
      globeMaterial={material}
      animateIn={false}
      showAtmosphere
      atmosphereColor={colours.atmosphere}
      atmosphereAltitude={0.14}
      enablePointerInteraction={false}
      onGlobeReady={() => {
        ready.current = true;
        apply(0);
      }}
      ringsData={ring ? [ring.point] : []}
      ringLat="lat"
      ringLng="lng"
      ringColor={() => colours.ring}
      ringMaxRadius={3.5}
      ringPropagationSpeed={1.6}
      ringRepeatPeriod={1400}
      pointsData={ring ? [ring.point] : []}
      pointLat="lat"
      pointLng="lng"
      pointColor={() => colours.ring}
      pointRadius={0.5}
      pointAltitude={0.01}
    />
    </div>
  );
};

export default HeroGlobe3D;
