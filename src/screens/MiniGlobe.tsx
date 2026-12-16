// A small static globe centred on a place, with that place highlighted: the reveal for outline modes.
// Orthographic projection from lib/projection.ts; decorative (the answer is also given in text).
// With `draggable` (Passport's fallback when the 3D globe can't run, WM, 9 Dec 2026) a drag turns it.
import { PointerEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { orthographic, orthographicPath } from '../lib/projection';
import { GeoScope, Point, RegionGeometry } from '../types';

// loadGlobe keeps one download per scope and forgets a failed one (audit C-08, 13 Dec 2026).
const shapesFor = (scope: GeoScope): Promise<GlobeShapes> => loadGlobe(scope);

const path = (geometry: RegionGeometry, project: ReturnType<typeof orthographic>, size: number, r: number): string =>
  orthographicPath(geometry, project, size, r);

export const MiniGlobe = ({
  scope,
  targetId,
  centre,
  size = 180,
  fills,
  draggable = false,
  glow = false,
  zoom = 1,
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
}) => {
  const clipId = useId();
  // Where the player has turned it to; a new `centre` from the parent starts again from there.
  const [view, setView] = useState<Point>(centre);
  useEffect(() => setView(centre), [centre.lat, centre.lng]); // eslint-disable-line react-hooks/exhaustive-deps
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
    // A drag across the globe's width turns it about 180°.
    const perPx = 180 / size;
    const lat = Math.max(-85, Math.min(85, d.from.lat + (e.clientY - d.y) * perPx));
    let lng = d.from.lng - (e.clientX - d.x) * perPx;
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
    const scale = r * zoom;
    let land = '';
    let target = '';
    const painted: Array<{ id: string; d: string; fill: string }> = [];
    for (const [id, geometry] of shapes.units) {
      if (id === targetId) target = path(geometry, project, size, scale);
      else if (fills?.has(id)) painted.push({ id, d: path(geometry, project, size, scale), fill: fills.get(id)! });
      else land += path(geometry, project, size, scale);
    }
    const context = shapes.contextLand.map((c) => path(c.geometry, project, size, scale)).join('');
    return { land, target, context, painted };
  }, [shapes, view, targetId, size, r, fills, zoom]);
  return (
    <svg
      className={draggable ? 'mini-globe draggable' : 'mini-globe'}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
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
      <circle cx={size / 2} cy={size / 2} r={r} className="hero-ocean" />
      {zoom > 1 ? (
        <clipPath id={clipId}>
          <circle cx={size / 2} cy={size / 2} r={r} />
        </clipPath>
      ) : null}
      {drawn ? (
        <g clipPath={zoom > 1 ? `url(#${clipId})` : undefined}>
          <path d={drawn.context} className="hero-context" />
          <path d={drawn.land} className="hero-land" />
          {drawn.painted.map((p) => (
            <path key={p.id} d={p.d} fill={p.fill} className="painted" />
          ))}
          <path d={drawn.target} className="mini-target" />
        </g>
      ) : null}
    </svg>
  );
};
