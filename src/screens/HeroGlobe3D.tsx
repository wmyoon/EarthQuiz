// Slowly rotating 3D globe for the Play screen (lazy chunk). A tap on land picks a region (Phase 3c);
// the globe never takes focus, drags or scroll gestures, so it can't trap a finger or a keyboard.
// It stops turning once a region is chosen, and stops drawing while the page is hidden.
import { useEffect, useMemo, useRef } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { GlobeShapes } from '../data/globe';
import { rewindForD3 } from '../surfaces/winding';
import { token } from '../ui/theme';
import { Point, RegionGeometry } from '../types';
import type { HeroRing } from './HeroGlobe';

type Datum = { id: string; geometry: RegionGeometry; context: boolean };

const HeroGlobe3D = ({
  shapes,
  centre,
  ring,
  highlight,
  chosen,
  onPick,
  size,
  onError,
}: {
  shapes: GlobeShapes;
  centre: [number, number];
  ring: HeroRing | null;
  highlight: ReadonlySet<string>;
  /** A region is chosen: hold still on it. */
  chosen: boolean;
  onPick?: (point: Point) => void;
  size: number;
  onError: () => void;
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
  const data = useMemo<Datum[]>(
    () => [
      ...[...shapes.units.entries()].map(([id, g]) => ({ id, geometry: rewindForD3(g), context: false })),
      ...shapes.contextLand.map((c) => ({ id: '', geometry: rewindForD3(c.geometry), context: true })),
    ],
    [shapes],
  );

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
    globe.pointOfView({ lng, lat, altitude: 1.75 }, ms);
    const controls = globe.controls();
    controls.autoRotate = !still;
    controls.autoRotateSpeed = 0.35;
    controls.enableZoom = false;
    controls.enableRotate = false;
    controls.enablePan = false;
    return true;
  };
  useEffect(() => {
    let frame = 0;
    const tick = (): void => {
      if (apply(0)) ready.current = true;
      else frame = requestAnimationFrame(tick);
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
      showAtmosphere
      atmosphereColor={colours.atmosphere}
      atmosphereAltitude={0.14}
      enablePointerInteraction={false}
      onGlobeReady={() => {
        ready.current = true;
        apply(0);
      }}
      polygonsData={data}
      polygonGeoJsonGeometry={(d) => (d as Datum).geometry as never}
      polygonCapColor={(d) => ((d as Datum).context ? colours.context : highlight.has((d as Datum).id) ? colours.lit : colours.land)}
      polygonSideColor={() => 'rgba(0,0,0,0)'}
      polygonStrokeColor={() => colours.line}
      polygonAltitude={0.004}
      polygonCapCurvatureResolution={5}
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
