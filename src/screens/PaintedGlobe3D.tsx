// A painted 3D globe (lazy chunk): places filled with given colours, the camera flying to a focus place.
// Passport paints stamped places with it. The player can turn and zoom it; it takes no answers. Places are painted
// on the map, not lifted off it: zoomed in, a lifted one stood beside its own spot.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { closestAltitude, followFinger, wholeGlobeAltitude, zoomOnPlace } from '../surfaces/globeCamera';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand, sharpenLand } from '../surfaces/landLoader';
import { LandLayer, useSceneObject } from '../surfaces/landMesh';
import { token } from '../ui/theme';
import { Point } from '../types';

const PaintedGlobe3D = ({
  fills,
  focus,
  targetId,
  width,
  height,
}: {
  fills: Map<string, string>;
  focus: Point | null;
  targetId?: string;
  /** The window's, which the canvas fills, so a globe that is zoomed in has no edge of its own. */
  width: number;
  height: number;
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
  // The map as one mesh (shared with the other globes).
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
  // Those coasts are drawn for the whole globe. Zoomed in, it gets the question globe's sharper ones; if they can't be
  // built, the first ones stay.
  const [zoomed, setZoomed] = useState(false);
  const onZoom = useCallback(({ altitude }: { altitude: number }) => {
    if (altitude < 1) setZoomed(true);
  }, []);
  useEffect(() => {
    if (!zoomed) return undefined;
    let alive = true;
    void sharpenLand().then((sharper) => alive && sharper && setLandBuffers(sharper.buffers));
    return () => {
      alive = false;
    };
  }, [zoomed]);
  const land = useMemo(() => (landBuffers ? new LandLayer(landBuffers, () => colours.land, colours.line) : null), [landBuffers, colours]);
  useEffect(() => () => land?.dispose(), [land]);
  useEffect(() => land?.recolour(colourOf), [land, fills, targetId, colours]); // eslint-disable-line react-hooks/exhaustive-deps
  useSceneObject(ref, land?.group ?? null);
  // It opens as small as it gets: whole, in the middle of its window. Pinched out further, it shrank to a dot.
  const whole = wholeGlobeAltitude(width, height);
  const closest = closestAltitude(height);
  useEffect(() => {
    const controls = ref.current?.controls();
    if (!controls) return;
    // three-globe: radius 100, camera distance = 100 × (1 + altitude).
    controls.minDistance = 100 * (1 + closest);
    controls.maxDistance = 100 * (1 + whole);
  }, [closest, whole]);
  useEffect(() => {
    const globe = ref.current;
    if (!globe) return undefined;
    const undo = [followFinger(globe), zoomOnPlace(globe)];
    return () => undo.forEach((each) => each());
  }, []);
  useEffect(() => {
    if (focus && ref.current) ref.current.pointOfView({ lat: focus.lat, lng: focus.lng, altitude: whole }, reduced ? 0 : 900);
  }, [focus, reduced, whole]);
  return (
    <Globe
      ref={ref}
      width={width}
      height={height}
      backgroundColor="rgba(0,0,0,0)"
      globeMaterial={material}
      showAtmosphere
      atmosphereColor={colours.atmosphere}
      atmosphereAltitude={0.14}
      onZoom={onZoom}
    />
  );
};

export default PaintedGlobe3D;
