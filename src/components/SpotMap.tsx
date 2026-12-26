// Quick Pick's map (Phase 3g): one place filled in, the land around it plain, nothing labelled. World maps
// are local (framed on the place, at least ~750 km either side, and wider until enough of the frame is
// other land to tell where it is: lib/spotFrame.ts); China shows the whole country. A place too small
// to see gets a ring. The text alternative gives what the picture shows (where and how big),
// never a name. Two fingers closing on a World map draw it back, to a third of its size at most, to show more of
// the world round the place; it can't be made larger than it opens, and each question opens as before (WM, 26 Dec
// 2026). China's map already shows the whole country and nothing beyond it, so it stays as it is.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { localScene, outlineSpan } from '../lib/geo';
import { lambertAzimuthal } from '../lib/projection';
import { areaText } from '../lib/measure';
import { formatLatLng } from '../surfaces/describe';
import { aboveFoot, keptSpotSize, smallestSpot, spotHalfSpan, widerFrame } from '../lib/spotFrame';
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
  /** Which question this is: a map that was drawn back opens as it always did on the next one, even one about the same place. */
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
  /** Once a player has drawn a map back, the land round the frame is drawn too. Until then the map costs what it did. */
  const [wide, setWide] = useState(false);
  const scene = useMemo(() => {
    const others = units.filter((u) => u.id !== target.id);
    const shapes = [target.geometry, ...context, ...others.map((u) => u.geometry)];
    /** The height of the part in view. */
    const room = H - foot;
    let paths: string[];
    let toScreen: (point: { lng: number; lat: number }) => [number, number];
    let shift: [number, number];
    /** How small two fingers may draw the map, as a share of how it opens: 1 if not at all. */
    let smallest = 1;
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
      smallest = smallestSpot(Math.hypot(W / 2, room / 2), Math.min(W, frame.height) / (2 * frame.halfSpan));
      // The land it then shows is beyond the frame it opens on: drawn on a frame as many times as wide and as tall.
      const drawn = widerFrame(W, frame, wide ? 1 / smallest : 1);
      ({ paths, toScreen } = localScene(target.labelPoint, drawn.halfSpan, shapes, drawn.width, drawn.height));
      shift = drawn.shift;
    }
    const [targetPath, ...rest] = paths;
    const contextPaths = rest.slice(0, context.length).join('');
    const land = rest.slice(context.length).join('');
    // How big the place is drawn: one that would be a speck gets a ring (Singapore, Hong Kong, Macau).
    const nums = targetPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    const drawnSize = xs.length ? { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), area: pathArea(targetPath) } : { width: 0, height: 0, area: 0 };
    return { targetPath, contextPaths, land, drawnSize, at: toScreen(target.labelPoint), shift, smallest };
  }, [scope, target, units, context, H, foot, unit, chinaBox, wide]);

  // Drawn back by a pinch, for the question it was made on: the next place opens as it always did.
  const of = `${question}:${target.id}`;
  const [drawnBack, setDrawnBack] = useState<{ of: string; size: number }>({ of, size: 1 });
  const { smallest } = scene;
  const size = keptSpotSize(drawnBack.of === of ? drawnBack.size : 1, smallest);
  /** The place, in the middle of the part in view: the map shrinks towards it, so it stays where it is. */
  const centre = [W / 2, (H - foot) / 2];
  // A place that has become a speck gets the ring too.
  const speck = scene.drawnSize.width * size < 14 || scene.drawnSize.height * size < 14 || scene.drawnSize.area * size * size < SPECK_AREA;
  /** Where each finger is, in CSS px. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
    if (event.pointerType !== 'touch' || smallest >= 1) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // A finger that slides off the map, onto the window over its foot, still counts.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A finger that has already lifted can't be held, and won't say that it lifted: it isn't counted.
      fingers.current.delete(event.pointerId);
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const was = fingers.current.get(event.pointerId);
    if (!was) return;
    const now = { x: event.clientX, y: event.clientY };
    fingers.current.set(event.pointerId, now);
    // Two fingers only: one finger moves nothing, and a third is somebody's palm.
    if (fingers.current.size !== 2) return;
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    const spread = other ? Math.hypot(was.x - other.x, was.y - other.y) : 0;
    if (!other || spread < 1) return;
    const by = Math.hypot(now.x - other.x, now.y - other.y) / spread;
    if (by < 1) setWide(true);
    setDrawnBack((last) => ({ of, size: keptSpotSize((last.of === of ? last.size : 1) * by, smallest) }));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    fingers.current.delete(event.pointerId);
  };
  // A trackpad's pinch reaches a page as the wheel with Ctrl held (⌘ and the wheel do the same). Listened to directly,
  // and not passively, so the browser doesn't shrink the whole page as well. The plain wheel still scrolls.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || smallest >= 1) return undefined;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const by = Math.exp(-event.deltaY * 0.01);
      if (by < 1) setWide(true);
      setDrawnBack((last) => ({ of, size: keptSpotSize((last.of === of ? last.size : 1) * by, smallest) }));
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [of, smallest]);
  const measure = useMeasure();
  // No region name: some are place names ("Hong Kong, Macau and Taiwan", "Australia and New Zealand"),
  // which would hint at an option (Gate 3, R4-1). Position and size are what the picture shows.
  const label = `Map with one place filled in, centred near ${formatLatLng(target.labelPoint)}, about ${areaText(target.areaKm2.value, measure)}.`;

  return (
    <figure
      // `pinches`: this map can be drawn back, so two fingers on it are its own (styles.css).
      className={`spot-map ${scope}${smallest < 1 ? ' pinches' : ''}`}
      ref={boxRef}
      // Lines keep their width on the screen however far the map is drawn back (styles.css divides by this).
      style={{ '--zoom': size } as CSSProperties}
      data-zoom={size.toFixed(2)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
        <rect width={W} height={H} className="hero-ocean" />
        <g transform={size < 1 ? `translate(${centre[0] * (1 - size)} ${centre[1] * (1 - size)}) scale(${size})` : undefined}>
        <g transform={scene.shift[0] || scene.shift[1] ? `translate(${scene.shift[0]} ${scene.shift[1]})` : undefined}>
        <path d={scene.contextPaths} className="hero-context" />
        <path d={scene.land} className="hero-land" />
        <path d={scene.targetPath} className="spot-target" />
        {speck ? (
          <>
            {/* The ring keeps its size on the screen as the map is drawn back. */}
            <circle cx={scene.at[0]} cy={scene.at[1]} r={13 / size} className="spot-ring-edge" />
            <circle cx={scene.at[0]} cy={scene.at[1]} r={13 / size} className="spot-ring" />
          </>
        ) : null}
        </g>
        </g>
      </svg>
    </figure>
  );
};
