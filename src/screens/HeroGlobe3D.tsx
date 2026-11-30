// Slowly rotating 3D globe for the home screen (lazy chunk). Takes no input: the home screen is for
// choosing what to play, and the globe must never block a tap on the buttons around it.
import { useEffect, useMemo, useRef } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { GlobeShapes } from '../data/globe';
import { rewindForD3 } from '../surfaces/winding';
import { token } from '../ui/theme';
import { RegionGeometry } from '../types';
import type { HeroRing } from './HeroGlobe';

type Datum = { geometry: RegionGeometry; context: boolean };

const HeroGlobe3D = ({
  shapes,
  centre,
  ring,
  size,
  onError,
}: {
  shapes: GlobeShapes;
  centre: [number, number];
  ring: HeroRing | null;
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
    }),
    [],
  );
  const material = useMemo(() => new MeshPhongMaterial({ color: colours.ocean, shininess: 4 }), [colours.ocean]);
  const data = useMemo<Datum[]>(
    () => [
      ...[...shapes.units.values()].map((g) => ({ geometry: rewindForD3(g), context: false })),
      ...shapes.contextLand.map((c) => ({ geometry: rewindForD3(c.geometry), context: true })),
    ],
    [shapes],
  );

  useEffect(() => {
    const onContextLost = (): void => onError();
    const canvas = globeRef.current?.renderer().domElement;
    canvas?.addEventListener('webglcontextlost', onContextLost);
    return () => canvas?.removeEventListener('webglcontextlost', onContextLost);
  }, [onError]);

  return (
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
        const globe = globeRef.current;
        if (!globe) return;
        globe.pointOfView({ lng: centre[0], lat: centre[1], altitude: 2.1 }, 0);
        const controls = globe.controls();
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.35;
        controls.enableZoom = false;
        controls.enableRotate = false;
        controls.enablePan = false;
      }}
      polygonsData={data}
      polygonGeoJsonGeometry={(d) => (d as Datum).geometry as never}
      polygonCapColor={(d) => ((d as Datum).context ? colours.context : colours.land)}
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
  );
};

export default HeroGlobe3D;
