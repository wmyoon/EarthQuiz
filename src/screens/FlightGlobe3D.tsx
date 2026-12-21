// Capital Flight's reveal on a 3D globe (lazy chunk): an arc from the given capital to each choice, as Pinpoint draws
// the one after a wrong answer (the list below names them; on the globe, labels were removed, WM 21 Dec 2026). The player can turn and zoom it to
// check the answer (WM, 21 Dec 2026). Built as Passport's globe (PaintedGlobe3D) is: the same land, camera and fingers.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Globe, { GlobeMethods } from 'react-globe.gl';
import { MeshPhongMaterial } from 'three';
import { closestAltitude, followFinger, wholeGlobeAltitude, zoomOnPlace } from '../surfaces/globeCamera';
import type { LandBuffers } from '../surfaces/landBuild';
import { loadWorldLand, sharpenLand } from '../surfaces/landLoader';
import { LandLayer, useSceneObject } from '../surfaces/landMesh';
import { token } from '../ui/theme';
import { Point } from '../types';

/** One end of the flight: where, and its colour's class (answer, picked, other, or from). */
export type FlightEnd = { point: Point; tone: 'answer' | 'picked' | 'other' | 'from' };

const FlightGlobe3D = ({ from, ends, centre, width, height }: { from: FlightEnd; ends: FlightEnd[]; centre: Point; width: number; height: number }) => {
  const ref = useRef<GlobeMethods | undefined>(undefined);
  const colours = useMemo(
    () => ({
      ocean: token('--color-ocean', '#1d2b3a'),
      land: token('--color-land', '#f2dfce'),
      context: token('--color-context-land', '#a89a8d'),
      line: token('--color-land-line', 'rgba(29,43,58,0.85)'),
      atmosphere: token('--color-atmosphere', '#f6c9a8'),
      answer: token('--color-correct', '#0d7680'),
      picked: token('--color-band-miss', '#990f3d'),
      // The list's grey: cream, the 3D globe's usual arc colour, was lost over land (iPhone check, 21 Dec 2026).
      other: token('--color-ink-soft', '#66605a'),
      from: token('--color-ink', '#262a33'),
    }),
    [],
  );
  const material = useMemo(() => new MeshPhongMaterial({ color: colours.ocean, shininess: 4 }), [colours.ocean]);
  useEffect(() => () => material.dispose(), [material]);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
  // Zoomed in, the sharper coasts, as on Passport's globe.
  const [zoomed, setZoomed] = useState(false);
  // The camera's height, so the end dots keep their size on screen: sized in degrees, they grew into blobs over the
  // arcs when zoomed in (iPhone check, 21 Dec 2026).
  const [altitude, setAltitude] = useState<number | null>(null);
  const onZoom = useCallback(({ altitude: now }: { altitude: number }) => {
    if (now < 1) setZoomed(true);
    setAltitude(now);
  }, []);
  useEffect(() => {
    if (!zoomed) return undefined;
    let alive = true;
    void sharpenLand().then((sharper) => alive && sharper && setLandBuffers(sharper.buffers));
    return () => {
      alive = false;
    };
  }, [zoomed]);
  const land = useMemo(() => (landBuffers ? new LandLayer(landBuffers, (_id, context) => (context ? colours.context : colours.land), colours.line) : null), [landBuffers, colours]);
  useEffect(() => () => land?.dispose(), [land]);
  useSceneObject(ref, land?.group ?? null);
  // Zoomed out, the globe is the drawn globe's size, as high as its frame: the camera's view is 50° high, so the globe's
  // edge meets the frame's top and bottom at 1 / sin 25° radii from its centre. Passport's leaves room for the glow.
  const whole = width >= height ? 1 / Math.sin((25 * Math.PI) / 180) - 1 : wholeGlobeAltitude(width, height);
  const closest = closestAltitude(height);
  useEffect(() => {
    const controls = ref.current?.controls();
    if (!controls) return;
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
    ref.current?.pointOfView({ lat: centre.lat, lng: centre.lng, altitude: whole }, reduced ? 0 : 900);
  }, [centre.lat, centre.lng, reduced, whole]);
  // The answer's arc last, so it is drawn over the others.
  const arcs = useMemo(() => [...ends].sort((a, b) => Number(a.tone === 'answer') - Number(b.tone === 'answer')).map((end) => ({ start: from.point, end: end.point, tone: end.tone })), [from, ends]);
  const dots = useMemo(() => [from, ...ends], [from, ends]);
  const colourOf = (tone: FlightEnd['tone']): string => (tone === 'answer' ? colours.answer : tone === 'picked' ? colours.picked : colours.other);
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
      // Pinpoint's arc after a wrong answer (Globe3D.tsx): the same stroke, dashes and run.
      arcsData={arcs}
      arcStartLat={(d) => (d as { start: Point }).start.lat}
      arcStartLng={(d) => (d as { start: Point }).start.lng}
      arcEndLat={(d) => (d as { end: Point }).end.lat}
      arcEndLng={(d) => (d as { end: Point }).end.lng}
      arcColor={(d: object) => colourOf((d as { tone: FlightEnd['tone'] }).tone)}
      // Pinpoint's 0.6 on its globe about 350 px across; this one is 200, so the same line on screen.
      // Thinner as the camera comes down, so zoomed in it stays a line, not a band over the place it starts from.
      arcStroke={Math.max(0.08, Math.min(1, (altitude ?? whole) / whole))}
      arcDashLength={reduced ? 1 : 0.5}
      arcDashGap={reduced ? 0 : 0.15}
      arcDashAnimateTime={reduced ? 0 : 1400}
      // A dot at each end, as on the drawn globe: the given capital dark and larger, the others in their arc's colour.
      pointsData={dots}
      pointLat={(d: object) => (d as FlightEnd).point.lat}
      pointLng={(d: object) => (d as FlightEnd).point.lng}
      pointColor={(d: object) => ((d as FlightEnd).tone === 'from' ? colours.from : colourOf((d as FlightEnd).tone))}
      pointRadius={(d: object) => ((d as FlightEnd).tone === 'from' ? 2 : 1.4) * Math.min(1, (altitude ?? whole) / whole)}
      pointAltitude={0.008}
    />
  );
};

export default FlightGlobe3D;
