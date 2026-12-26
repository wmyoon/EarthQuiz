// Quick Pick's map (Phase 3g): one place filled in, the land around it plain, nothing labelled. World maps
// are local (framed on the place, at least ~750 km either side, and wider until enough of the frame is
// other land to tell where it is: lib/spotFrame.ts); China shows the whole country. A place too small
// to see gets a ring. The text alternative gives what the picture shows (where and how big),
// never a name. Two fingers magnify it, up to eight times, and one then moves it; each question opens whole
// (WM, 26 Dec 2026).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { localScene, outlineSpan } from '../lib/geo';
import { lambertAzimuthal } from '../lib/projection';
import { areaText } from '../lib/measure';
import { formatLatLng } from '../surfaces/describe';
import { aboveFoot, keptSpotView, spotHalfSpan, WHOLE_SPOT, zoomedSpotView } from '../lib/spotFrame';
import type { SpotView } from '../lib/spotFrame';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { useMeasure } from '../ui/measure';

const W = 320;
/** The drawing takes the shape of its box, so the sea and land fill it edge to edge (Gate 3, R2-2): no
 * letterbox bands, no straight false coasts. The height is measured; 240 until it is. */
const H_DEFAULT = 240;
const CHINA_CENTRE = { lng: 104, lat: 35.5 };
/** The sea kept round China, in CSS px. */
const CHINA_MARGIN = 6;
/** Below this filled area (viewBox units²) a place gets a ring: an archipelago can be wide and still
 * invisible (Gate 3, R2-1). */
const SPECK_AREA = 150;

/** Filled area of an SVG path of straight segments (M/L/Z), summing each ring's absolute area. */
const pathArea = (d: string): number => {
  let total = 0;
  for (const ring of d.split('M').slice(1)) {
    const nums = ring.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    let area = 0;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const j = (i + 2) % (nums.length - (nums.length % 2));
      area += nums[i] * nums[j + 1] - nums[j] * nums[i + 1];
    }
    total += Math.abs(area) / 2;
  }
  return total;
};

export const SpotMap = ({
  scope,
  target,
  units,
  context = [],
  covered = 0,
  question = '',
}: {
  scope: GeoScope;
  target: GeoUnitRecord;
  units: GeoUnitRecord[];
  context?: RegionGeometry[];
  /** How much of the map a window over its foot covers (CSS px): the place, or China, is drawn in the middle of the rest. */
  covered?: number;
  /** Which question this is: a map that was magnified opens whole on the next one, even one about the same place. */
  question?: string | number;
}) => {
  const boxRef = useRef<HTMLElement | null>(null);
  const [H, setH] = useState(H_DEFAULT);
  /** viewBox units per CSS px. */
  const [unit, setUnit] = useState(1);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => {
      const { width, height } = box.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setH(Math.round(Math.min(4 * W, Math.max(0.2 * W, (W * height) / width))));
        setUnit(W / width);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  // China's own extent (Lambert units about CHINA_CENTRE, y up), so it can be fitted to the frame closely.
  const chinaBox = useMemo(() => {
    if (scope !== 'china') return null;
    const project = lambertAzimuthal(CHINA_CENTRE.lng, CHINA_CENTRE.lat);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const u of units) {
      const polygons = u.geometry.type === 'Polygon' ? [u.geometry.coordinates as number[][][]] : (u.geometry.coordinates as number[][][][]);
      for (const ring of polygons.flat()) {
        for (const [lng, lat] of ring) {
          const [x, y] = project(lng, lat);
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }
    return minX < maxX ? { minX, maxX, minY, maxY } : null;
  }, [scope, units]);
  /** The part of the drawing behind the window over its foot, in the drawing's units. */
  const foot = Math.min(H / 2, covered * unit);
  const scene = useMemo(() => {
    const others = units.filter((u) => u.id !== target.id);
    const shapes = [target.geometry, ...context, ...others.map((u) => u.geometry)];
    /** The height of the part in view. */
    const room = H - foot;
    let paths: string[];
    let toScreen: (point: { lng: number; lat: number }) => [number, number];
    let shift: [number, number];
    if (scope === 'china' && chinaBox) {
      // China as large as the part in view allows, a slim margin round it.
      const margin = CHINA_MARGIN * unit;
      const scale = Math.min((W - 2 * margin) / (chinaBox.maxX - chinaBox.minX), (room - 2 * margin) / (chinaBox.maxY - chinaBox.minY));
      // Drawn on a frame three times the size, then moved into place, so land at every edge is still drawn.
      const FW = 3 * W;
      const FH = 3 * H;
      ({ paths, toScreen } = localScene(CHINA_CENTRE, Math.min(FW, FH) / (2 * scale), shapes, FW, FH));
      const height = (chinaBox.maxY - chinaBox.minY) * scale;
      const top = Math.max(margin, (room - height) / 2);
      shift = [W / 2 - ((chinaBox.minX + chinaBox.maxX) / 2) * scale - FW / 2, top + chinaBox.maxY * scale - FH / 2];
    } else {
      // A remote island's own frame would be open sea (Bermuda, Kiribati: WM, 7 Dec 2026), so it widens
      // until there is land to place it by.
      const halfSpan = spotHalfSpan(
        target.labelPoint,
        Math.min(0.9, Math.max(0.12, outlineSpan(target.outlineGeometry ?? target.geometry) * 1.5)),
        W / room,
        [...context, ...others.map((u) => u.geometry)],
      );
      const frame = aboveFoot(W, H, foot, halfSpan);
      ({ paths, toScreen } = localScene(target.labelPoint, frame.halfSpan, shapes, W, frame.height));
      shift = [0, frame.shift];
    }
    const [targetPath, ...rest] = paths;
    const contextPaths = rest.slice(0, context.length).join('');
    const land = rest.slice(context.length).join('');
    // Ring a place that would be a speck (Singapore, Hong Kong, Macau).
    const nums = targetPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    const small =
      !xs.length || Math.max(...xs) - Math.min(...xs) < 14 || Math.max(...ys) - Math.min(...ys) < 14 || pathArea(targetPath) < SPECK_AREA;
    return { targetPath, contextPaths, land, ring: small ? toScreen(target.labelPoint) : null, shift };
  }, [scope, target, units, context, H, foot, unit, chinaBox]);

  // Magnified by a pinch, for the question it was made on: the next place opens whole.
  const of = `${question}:${target.id}`;
  const [zoomed, setZoomed] = useState<{ of: string; view: SpotView }>({ of, view: WHOLE_SPOT });
  const view = keptSpotView(zoomed.of === of ? zoomed.view : WHOLE_SPOT, W, H, foot);
  /** Where each finger (or the mouse, held down) is, in CSS px. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const svgRef = useRef<SVGSVGElement | null>(null);
  /**
   * The screen in the drawing's units, read from the drawing itself: where its corner is and how many units a CSS px
   * is. The drawing's height is a whole number of units, so it is a hair off the box's own shape and corner, and a
   * map magnified eight times would show the difference.
   */
  const onScreen = (): { left: number; top: number; per: number } => {
    const drawn = svgRef.current?.getScreenCTM();
    if (drawn && drawn.a > 0) return { left: drawn.e, top: drawn.f, per: 1 / drawn.a };
    const box = boxRef.current?.getBoundingClientRect();
    return { left: box?.left ?? 0, top: box?.top ?? 0, per: unit };
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // A finger that slides off the map, onto the window over its foot, still moves the map.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* A pointer that has already gone can't be held: the map just stops following it at its edge. */
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const was = fingers.current.get(event.pointerId);
    if (!was || fingers.current.size > 2) return;
    const now = { x: event.clientX, y: event.clientY };
    fingers.current.set(event.pointerId, now);
    const { left, top, per } = onScreen();
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    setZoomed((last) => {
      const from = last.of === of ? last.view : WHOLE_SPOT;
      let next: SpotView;
      if (other) {
        // Two fingers: the point between them stays under them as they part, close or travel.
        const spread = Math.hypot(was.x - other.x, was.y - other.y);
        if (spread < 1) return last;
        const middle = { x: (was.x + other.x) / 2, y: (was.y + other.y) / 2 };
        next = zoomedSpotView(from, Math.hypot(now.x - other.x, now.y - other.y) / spread, (middle.x - left) * per, (middle.y - top) * per);
        next = { ...next, x: next.x + ((now.x - was.x) / 2) * per, y: next.y + ((now.y - was.y) / 2) * per };
      } else {
        // One finger moves a magnified map; a whole one stays where it is.
        if (from.k === 1) return last;
        next = { ...from, x: from.x + (now.x - was.x) * per, y: from.y + (now.y - was.y) * per };
      }
      return { of, view: keptSpotView(next, W, H, foot) };
    });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    fingers.current.delete(event.pointerId);
  };
  // A trackpad's pinch reaches a page as the wheel with Ctrl held (⌘ and the wheel do the same). Listened to directly,
  // and not passively, so the browser doesn't magnify the whole page as well. The plain wheel still scrolls.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const drawn = svgRef.current?.getScreenCTM();
      const rect = box.getBoundingClientRect();
      const [px, py] = drawn && drawn.a > 0 ? [(event.clientX - drawn.e) / drawn.a, (event.clientY - drawn.f) / drawn.d] : [(event.clientX - rect.left) * unit, (event.clientY - rect.top) * unit];
      const factor = Math.exp(-event.deltaY * 0.01);
      setZoomed((last) => ({ of, view: keptSpotView(zoomedSpotView(last.of === of ? last.view : WHOLE_SPOT, factor, px, py), W, H, foot) }));
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [of, unit, H, foot]);
  const measure = useMeasure();
  // No region name: some are place names ("Hong Kong, Macau and Taiwan", "Australia and New Zealand"),
  // which would hint at an option (Gate 3, R4-1). Position and size are what the picture shows.
  const label = `Map with one place filled in, centred near ${formatLatLng(target.labelPoint)}, about ${areaText(target.areaKm2.value, measure)}.`;

  return (
    <figure
      className={`spot-map ${scope}${view.k > 1 ? ' zoomed' : ''}`}
      ref={boxRef}
      // Lines keep their width on the screen however far the map is magnified (styles.css divides by this).
      style={{ '--zoom': view.k } as CSSProperties}
      data-zoom={view.k.toFixed(2)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
        <rect width={W} height={H} className="hero-ocean" />
        <g transform={view.k > 1 ? `translate(${view.x} ${view.y}) scale(${view.k})` : undefined}>
        <g transform={scene.shift[0] || scene.shift[1] ? `translate(${scene.shift[0]} ${scene.shift[1]})` : undefined}>
        <path d={scene.contextPaths} className="hero-context" />
        <path d={scene.land} className="hero-land" />
        <path d={scene.targetPath} className="spot-target" />
        {scene.ring ? (
          <>
            {/* The ring keeps its size on the screen, so a magnified speck isn't hidden under it. */}
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13 / view.k} className="spot-ring-edge" />
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13 / view.k} className="spot-ring" />
          </>
        ) : null}
        </g>
        </g>
      </svg>
    </figure>
  );
};
