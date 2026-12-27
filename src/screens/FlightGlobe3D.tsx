// Capital Flight's reveal on a 3D globe (lazy chunk): an arc from the given capital to each choice, as Pinpoint draws
// the one after a wrong answer (the list below names them; on the globe, labels were removed, WM 21 Dec 2026). The
// player can turn and zoom it to check the answer (WM, 21 Dec 2026). Its land, camera and fingers are Passport's
// globe's too (surfaces/useShownGlobe.ts).
import { useCallback, useEffect, useMemo, useState } from 'react';
import Globe from 'react-globe.gl';
import { wholeGlobeAltitude } from '../surfaces/globeCamera';
import { useShownGlobe } from '../surfaces/useShownGlobe';
import { token } from '../ui/theme';
import { Point } from '../types';

/** One end of the flight: where, and its colour's class (the answer, another choice, or the given capital). */
export type FlightEnd = { point: Point; tone: 'answer' | 'other' | 'from' };

const FlightGlobe3D = ({ from, ends, centre, width, height }: { from: FlightEnd; ends: FlightEnd[]; centre: Point; width: number; height: number }) => {
  const tones = useMemo(
    () => ({
      answer: token('--color-correct', '#0d7680'),
      // The list's grey: cream, the 3D globe's usual arc colour, was lost over land (iPhone check, 21 Dec 2026).
      other: token('--color-ink-soft', '#66605a'),
      from: token('--color-ink', '#262a33'),
    }),
    [],
  );
  // Zoomed out, the globe is the drawn globe's size, as high as its frame: the camera's view is 50° high, so the globe's
  // edge meets the frame's top and bottom at 1 / sin 25° radii from its centre. Passport's leaves room for the glow.
  const whole = width >= height ? 1 / Math.sin((25 * Math.PI) / 180) - 1 : wholeGlobeAltitude(width, height);
  const { ref, globe, reduced } = useShownGlobe({ width, height, whole });
  // The camera's height, so the end dots keep their size on screen: sized in degrees, they grew into blobs over the
  // arcs when zoomed in (iPhone check, 21 Dec 2026).
  const [altitude, setAltitude] = useState<number | null>(null);
  const sharpen = globe.onZoom;
  const onZoom = useCallback(
    (view: { altitude: number }) => {
      sharpen(view);
      setAltitude(view.altitude);
    },
    [sharpen],
  );
  useEffect(() => {
    ref.current?.pointOfView({ lat: centre.lat, lng: centre.lng, altitude: whole }, reduced ? 0 : 900);
  }, [ref, centre.lat, centre.lng, reduced, whole]);
  // The answer's arc last, so it is drawn over the others.
  const arcs = useMemo(() => [...ends].sort((a, b) => Number(a.tone === 'answer') - Number(b.tone === 'answer')).map((end) => ({ start: from.point, end: end.point, tone: end.tone })), [from, ends]);
  const dots = useMemo(() => [from, ...ends], [from, ends]);
  const colourOf = (tone: FlightEnd['tone']): string => (tone === 'answer' ? tones.answer : tones.other);
  return (
    <Globe
      ref={ref}
      {...globe}
      onZoom={onZoom}
      // Pinpoint's arc after a wrong answer (Globe3D.tsx): the same stroke, dashes and run.
      arcsData={arcs}
      arcStartLat={(d) => (d as { start: Point }).start.lat}
      arcStartLng={(d) => (d as { start: Point }).start.lng}
      arcEndLat={(d) => (d as { end: Point }).end.lat}
      arcEndLng={(d) => (d as { end: Point }).end.lng}
      arcColor={(d: object) => colourOf((d as { tone: FlightEnd['tone'] }).tone)}
      // Pinpoint's 0.6 on its globe about 350 px across; on this one at its least, 200 px, 1 is the same line.
      // Thinner as the camera comes down, so zoomed in it stays a line, not a band over the place it starts from.
      arcStroke={Math.max(0.08, Math.min(1, (altitude ?? whole) / whole))}
      arcDashLength={reduced ? 1 : 0.5}
      arcDashGap={reduced ? 0 : 0.15}
      arcDashAnimateTime={reduced ? 0 : 1400}
      // A dot at each end, as on the drawn globe: the given capital dark and larger, the others in their arc's colour.
      pointsData={dots}
      pointLat={(d: object) => (d as FlightEnd).point.lat}
      pointLng={(d: object) => (d as FlightEnd).point.lng}
      pointColor={(d: object) => ((d as FlightEnd).tone === 'from' ? tones.from : colourOf((d as FlightEnd).tone))}
      pointRadius={(d: object) => ((d as FlightEnd).tone === 'from' ? 2 : 1.4) * Math.min(1, (altitude ?? whole) / whole)}
      pointAltitude={0.008}
    />
  );
};

export default FlightGlobe3D;
