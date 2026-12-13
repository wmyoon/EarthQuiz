// A painted 3D globe (lazy chunk): places filled with given colours, the camera flying to a focus place.
// Passport paints stamped places with it. The player can turn and zoom it; it takes no answers.
import { useEffect, useMemo, useRef, useState } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { GlobeShapes } from '../data/globe';
import { LandBuffers, landParts, sliceLandBuffers } from '../surfaces/landBuild';
import { LAND_RESOLUTION, loadWorldLand } from '../surfaces/landLoader';
import { LAND_ALTITUDE, LandLayer, RAISED_ALTITUDE, useSceneObject } from '../surfaces/landMesh';
import { token } from '../ui/theme';
import { Point } from '../types';

const PaintedGlobe3D = ({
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
  // Freed when replaced or on leaving (audit C-11, 13 Dec 2026).
  useEffect(() => () => material.dispose(), [material]);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // The map as one mesh (shared with the other globes); stamped places and the focus place are a second
  // mesh lifted out of it in their own colours.
  const colourOf = (id: string, context: boolean): string =>
    id === targetId ? colours.target : fills.get(id) ?? (context ? colours.context : colours.land);
  const [landBuffers, setLandBuffers] = useState<LandBuffers | null>(null);
  useEffect(() => {
    let alive = true;
    loadWorldLand()
      .then((built) => alive && setLandBuffers(built))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const land = useMemo(() => (landBuffers ? new LandLayer(landBuffers, () => colours.land, colours.line) : null), [landBuffers, colours]);
  useEffect(() => () => land?.dispose(), [land]);
  useEffect(() => land?.recolour(colourOf), [land, fills, targetId, colours]); // eslint-disable-line react-hooks/exhaustive-deps
  const raisedKey = [...fills.keys(), targetId ?? ''].sort().join(',');
  // Cut from the world's land, built off the main thread, rather than triangulated again (audit P-02).
  const raised = useMemo(() => {
    const ids = new Set(raisedKey.split(',').filter(Boolean));
    if (!landBuffers || !ids.size) return null;
    const cut = sliceLandBuffers(landBuffers, landParts(shapes), ids, LAND_RESOLUTION);
    return cut.positions.length ? new LandLayer(cut, () => colours.land, colours.line, LAND_ALTITUDE) : null;
  }, [landBuffers, shapes, raisedKey, colours]);
  useEffect(() => {
    raised?.raise(RAISED_ALTITUDE, reduced ? 0 : 300);
    return () => raised?.dispose();
  }, [raised, reduced]);
  useEffect(() => raised?.recolour(colourOf), [raised, fills, targetId, colours]); // eslint-disable-line react-hooks/exhaustive-deps
  useSceneObject(ref, land?.group ?? null);
  useSceneObject(ref, raised?.group ?? null);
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
    />
  );
};

export default PaintedGlobe3D;
