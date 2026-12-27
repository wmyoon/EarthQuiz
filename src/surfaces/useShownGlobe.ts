// What the 3D globes that only show something have in common: Passport's (screens/PaintedGlobe3D.tsx) and Capital
// Flight's (screens/FlightGlobe3D.tsx). The sea, the land as one mesh with sharper coasts once zoomed in, and a camera
// a finger turns and zooms between two heights. They take no answers; the globe a pin is dropped on is Globe3D.tsx.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { token } from '../ui/theme';
import { closestAltitude, followFinger, zoomOnPlace } from './globeCamera';
import type { LandBuffers } from './landBuild';
import { loadWorldLand, sharpenLand } from './landLoader';
import { LandLayer, useSceneObject } from './landMesh';

type ShownGlobe = {
  width: number;
  height: number;
  /** The camera's height with the whole globe in view, and the furthest it goes: pinched out further, it shrank to a dot. */
  whole: number;
};

export const useShownGlobe = ({ width, height, whole }: ShownGlobe) => {
  const ref = useRef<GlobeMethods | undefined>(undefined);
  const colours = useMemo(
    () => ({
      ocean: token('--color-ocean', '#1d2b3a'),
      land: token('--color-land', '#f2dfce'),
      context: token('--color-context-land', '#a89a8d'),
      line: token('--color-land-line', 'rgba(29,43,58,0.85)'),
      atmosphere: token('--color-atmosphere', '#f6c9a8'),
    }),
    [],
  );
  const material = useMemo(() => new MeshPhongMaterial({ color: colours.ocean, shininess: 4 }), [colours.ocean]);
  // Freed when replaced or on leaving (audit C-11, 13 Dec 2026).
  useEffect(() => () => material.dispose(), [material]);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // The map as one mesh (shared with the other globes).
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
  const land = useMemo(
    () => (landBuffers ? new LandLayer(landBuffers, (_id, context) => (context ? colours.context : colours.land), colours.line) : null),
    [landBuffers, colours],
  );
  useEffect(() => () => land?.dispose(), [land]);
  useSceneObject(ref, land?.group ?? null);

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

  return {
    ref,
    colours,
    land,
    reduced,
    /** What <Globe> is given, beside its ref and what the screen draws on it. */
    globe: {
      width,
      height,
      backgroundColor: 'rgba(0,0,0,0)',
      globeMaterial: material,
      showAtmosphere: true,
      atmosphereColor: colours.atmosphere,
      atmosphereAltitude: 0.14,
      onZoom,
    },
  };
};
