// A small static globe centred on a place, with that place highlighted: the reveal for outline modes.
// Orthographic projection from lib/projection.ts; decorative (the answer is also given in text).
// With `draggable` (Passport's fallback when the 3D globe can't run, WM, 9 Dec 2026) a drag turns it.
// With `flights`, lines over the globe from one point to others (Capital Flight's reveal, 21 Dec 2026).
import { PointerEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { EARTH_RADIUS_KM, greatCirclePoints, haversineDistanceKm } from '../lib/geo';
import { orthographic, orthographicPath } from '../lib/projection';
import { GeoScope, Point, RegionGeometry } from '../types';

// loadGlobe keeps one download per scope and forgets a failed one (audit C-08, 13 Dec 2026).
const shapesFor = (scope: GeoScope): Promise<GlobeShapes> => loadGlobe(scope);

const path = (geometry: RegionGeometry, project: ReturnType<typeof orthographic>, size: number, r: number): string =>
  orthographicPath(geometry, project, size, r);

/** Lines from `from` to each of `to`, each with its class (its colour); a line is drawn where it's on the near side. */
export type Flights = { from: Point; to: Array<{ point: Point; className: string }> };

/** How far + and − can zoom (`zoomable`), times the globe's own `zoom`. */
const MAX_ZOOM = 8;

/**
 * A flight's arc as an SVG path, and its far end if that can be seen. Like Pinpoint's arc after a wrong answer (WM, 21
 * Dec 2026): it rises off the globe, higher the longer the flight (the 3D globe's own rule, three-globe's automatic
 * altitude: half the angle covered, times 0.5), and is hidden only where the globe is in front of it.
 */
const flightPath = (from: Point, to: Point, project: ReturnType<typeof orthographic>, size: number, r: number): { d: string; end?: [number, number] } => {
  let d = '';
  let pen = false;
  let end: [number, number] | undefined;
  const points = greatCirclePoints(from, to);
  const angle = haversineDistanceKm(from, to) / EARTH_RADIUS_KM;
  const top = (angle / 2) * 0.5;
  points.forEach((point, i) => {
    const lift = 1 + top * Math.sin((Math.PI * i) / (points.length - 1));
    const [ux, uy, front] = project(point.lng, point.lat);
    const [x0, y0] = [ux * lift, uy * lift];
    const visible = front || Math.hypot(x0, y0) > 1;
    if (!visible) {
      pen = false;
      end = undefined;
      return;
    }
    const x = size / 2 + r * x0;
    const y = size / 2 - r * y0;
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
    end = [x, y];
  });
  return { d, end };
};

export const MiniGlobe = ({
  scope,
  targetId,
  centre,
  size = 180,
  fills,
  draggable = false,
  glow = false,
  zoom = 1,
  flights,
  zoomable = false,
  frameWidth,
}: {
  scope: GeoScope;
  targetId?: string;
  centre: Point;
  size?: number;
  /** Per-place fill colours (e.g. Passport stamps). */
  fills?: Map<string, string>;
  /** A drag turns the globe (one finger or the mouse). */
  draggable?: boolean;
  /** Light round the edge, as on Home's drawn globe: for a background as dark as the sea, which hides the edge. */
  glow?: boolean;
  /** Draws the land this many times bigger, cut off at the circle's edge. */
  zoom?: number;
  flights?: Flights;
  /** + and − buttons beside it, and a mouse wheel, zoom it (Capital Flight's reveal, WM, 21 Dec 2026). */
  zoomable?: boolean;
  /**
   * Wider than `size`: the globe in the middle of a frame this wide, which zooming in fills, not a round window (WM, 21
   * Dec 2026). The globe's drawing stays in its own square; the frame only shows more on either side.
   */
  frameWidth?: number;
}) => {
  const [closer, setCloser] = useState(1);
  const clipId = useId();
  // Where the player has turned it to; a new `centre` from the parent starts again from there.
  const [view, setView] = useState<Point>(centre);
  useEffect(() => setView(centre), [centre.lat, centre.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  // Zoom and turn are the player's only while they can change them: once + and − go (Capital Flight's next question),
  // the globe is back to its own view. Kept, China's next question stayed zoomed in, beyond change (WM, 21 Dec 2026).
  useEffect(() => {
    if (zoomable) return;
    setCloser(1);
    setView(centre);
  }, [zoomable]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ id: number; x: number; y: number; from: Point } | null>(null);
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggable) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // keeps the drag when the finger leaves the globe
    } catch {
      // not a live pointer: the drag still works while over the globe
    }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: view };
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // A drag across the globe's width turns it about 180°. Magnified (China, or zoomed in), the land under the finger
    // follows the finger: at the fixed rate it raced several times faster than the drag (WM, 21 Dec 2026).
    const magnified = zoom * closer;
    const perPx = magnified > 1 ? 180 / Math.PI / (r * magnified) : 180 / size;
    const lat = Math.max(-85, Math.min(85, d.from.lat + (e.clientY - d.y) * perPx));
    // Magnified, a sideways drag also allows for the meridians closing up away from the equator.
    const across = magnified > 1 ? Math.max(0.2, Math.cos((d.from.lat * Math.PI) / 180)) : 1;
    let lng = d.from.lng - ((e.clientX - d.x) * perPx) / across;
    lng = ((((lng + 180) % 360) + 360) % 360) - 180;
    setView({ lat, lng });
  };
  const onPointerEnd = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  useEffect(() => {
    let alive = true;
    shapesFor(scope)
      .then((s) => alive && setShapes(s))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope]);
  const r = glow ? size * 0.44 : size / 2 - 4;
  const drawn = useMemo(() => {
    if (!shapes) return null;
    const project = orthographic(view.lng, view.lat);
    const scale = r * zoom * closer;
    let land = '';
    let target = '';
    const painted: Array<{ id: string; d: string; fill: string }> = [];
    for (const [id, geometry] of shapes.units) {
      if (id === targetId) target = path(geometry, project, size, scale);
      else if (fills?.has(id)) painted.push({ id, d: path(geometry, project, size, scale), fill: fills.get(id)! });
      else land += path(geometry, project, size, scale);
    }
    const context = shapes.contextLand.map((c) => path(c.geometry, project, size, scale)).join('');
    const lines = (flights?.to ?? []).map((to) => ({ ...flightPath(flights!.from, to.point, project, size, scale), className: to.className }));
    const [sx, sy, startVisible] = flights ? project(flights.from.lng, flights.from.lat) : [0, 0, false];
    const start: [number, number] | undefined = startVisible ? [size / 2 + scale * sx, size / 2 - scale * sy] : undefined;
    return { land, target, context, painted, lines, start };
  }, [shapes, view, targetId, size, r, fills, zoom, flights, closer]);
  const zoomBy = (factor: number): void => setCloser((c) => Math.min(MAX_ZOOM, Math.max(1, c * factor)));
  const frame = Math.max(size, frameWidth ?? size);
  const framed = frameWidth !== undefined;
  const svg = (
    <svg
      className={draggable ? 'mini-globe draggable' : 'mini-globe'}
      viewBox={`${-((frame - size) / 2)} 0 ${frame} ${size}`}
      width={frame}
      height={size}
      aria-hidden="true"
      focusable="false"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onWheel={zoomable ? (e) => zoomBy(e.deltaY < 0 ? 1.25 : 0.8) : undefined}
    >
      {glow ? (
        <>
          <radialGradient id={`${clipId}-glow`}>
            <stop offset="88%" stopColor="var(--color-atmosphere)" stopOpacity="0.5" />
            <stop offset="100%" stopColor="var(--color-atmosphere)" stopOpacity="0" />
          </radialGradient>
          <circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${clipId}-glow)`} />
        </>
      ) : null}
      {/* In a frame, the whole zoomed globe's sea, cut only by the frame's edges; else the round window. */}
      {framed && zoom * closer > 1 ? (
        // Zoomed in (China always is), sea fills the frame: the globe's own edge showed as curves at its corners.
        <rect x={-((frame - size) / 2)} y={0} width={frame} height={size} className="hero-ocean" />
      ) : (
        <circle cx={size / 2} cy={size / 2} r={r} className="hero-ocean" />
      )}
      {zoom * closer > 1 && !framed ? (
        <clipPath id={clipId}>
          <circle cx={size / 2} cy={size / 2} r={r} />
        </clipPath>
      ) : null}
      {drawn ? (
        <g clipPath={zoom * closer > 1 && !framed ? `url(#${clipId})` : undefined}>
          <path d={drawn.context} className="hero-context" />
          <path d={drawn.land} className="hero-land" />
          {drawn.painted.map((p) => (
            <path key={p.id} d={p.d} fill={p.fill} className="painted" />
          ))}
          <path d={drawn.target} className="mini-target" />
          {/* The given city's lines, the most important (the answer) drawn last, on top. */}
          {drawn.lines.map((line, i) => (
            <g key={i} className={`flight ${line.className}`}>
              {/* pathLength 1: the dashes are fractions of the arc, as on the 3D globe (0.5 dash, 0.15 gap). */}
              <path d={line.d} className="flight-line" pathLength={1} />
              {line.end ? <circle cx={line.end[0]} cy={line.end[1]} r={3.5} className="flight-end" /> : null}
            </g>
          ))}
          {drawn.start ? <circle cx={drawn.start[0]} cy={drawn.start[1]} r={4.5} className="flight-start" /> : null}
        </g>
      ) : null}
    </svg>
  );
  if (!zoomable) return svg;
  return (
    <div className="mini-globe-box">
      {svg}
      <div className="zoom-buttons">
        <button type="button" className="zoom-button" aria-label="Zoom in" disabled={closer >= MAX_ZOOM} onClick={() => zoomBy(1.6)}>
          +
        </button>
        <button type="button" className="zoom-button" aria-label="Zoom out" disabled={closer <= 1} onClick={() => zoomBy(1 / 1.6)}>
          −
        </button>
      </div>
    </div>
  );
};
