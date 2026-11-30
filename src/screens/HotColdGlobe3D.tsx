// Hot & Cold on the 3D globe (lazy chunk): guessed places painted cold → hot, the camera flying to each new
// guess. The player can turn and zoom it; it takes no answers (guesses are typed), so it never picks.
import { useEffect, useMemo, useRef } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { GlobeShapes } from '../data/globe';
import { rewindForD3 } from '../surfaces/winding';
import { token } from '../ui/theme';
import { Point, RegionGeometry } from '../types';

type Datum = { id: string; geometry: RegionGeometry; context: boolean };

const HotColdGlobe3D = ({
  shapes,
  fills,
  focus,
  targetId,
  size,
}: {
  shapes: GlobeShapes;
  fills: Map<string, string>;
  focus: Point | null;
  targetId?: string;
  size: number;
}) => {
  const ref = useRef<GlobeMethods | undefined>(undefined);
  const colours = useMemo(
    () => ({
      ocean: token('--color-ocean', '#1d2b3a'),
      land: token('--color-land', '#f2dfce'),
      context: token('--color-context-land', '#a89a8d'),
      line: token('--color-land-line', 'rgba(29,43,58,0.85)'),
      target: token('--color-target', '#990f3d'),
      atmosphere: token('--color-atmosphere', '#f6c9a8'),
    }),
    [],
  );
  const material = useMemo(() => new MeshPhongMaterial({ color: colours.ocean, shininess: 4 }), [colours.ocean]);
  const data = useMemo<Datum[]>(
    () => [
      ...[...shapes.units.entries()].map(([id, g]) => ({ id, geometry: rewindForD3(g), context: false })),
      ...shapes.contextLand.map((c) => ({ id: `ctx:${c.name}`, geometry: rewindForD3(c.geometry), context: true })),
    ],
    [shapes],
  );
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (focus && ref.current) ref.current.pointOfView({ lat: focus.lat, lng: focus.lng, altitude: 1.8 }, reduced ? 0 : 900);
  }, [focus, reduced]);
  return (
    <Globe
      ref={ref}
      width={size}
      height={size}
      backgroundColor="rgba(0,0,0,0)"
      globeMaterial={material}
      showAtmosphere
      atmosphereColor={colours.atmosphere}
      atmosphereAltitude={0.14}
      polygonsData={data}
      polygonGeoJsonGeometry={(d) => (d as Datum).geometry as never}
      polygonCapColor={(d) => {
        const datum = d as Datum;
        if (datum.id === targetId) return colours.target;
        return fills.get(datum.id) ?? (datum.context ? colours.context : colours.land);
      }}
      polygonSideColor={() => 'rgba(0,0,0,0)'}
      polygonStrokeColor={() => colours.line}
      polygonAltitude={(d) => (fills.has((d as Datum).id) || (d as Datum).id === targetId ? 0.012 : 0.004)}
      polygonCapCurvatureResolution={5}
      polygonsTransitionDuration={reduced ? 0 : 300}
    />
  );
};

export default HotColdGlobe3D;
