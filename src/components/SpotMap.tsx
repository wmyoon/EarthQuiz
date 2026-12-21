// Name It's map (Phase 3g): one place filled in, the land around it plain, nothing labelled. World maps
// are local (framed on the place, at least ~750 km either side, and wider until enough of the frame is
// other land to tell where it is: lib/spotFrame.ts); China shows the whole country. A place too small
// to see gets a ring. The text alternative gives what the picture shows (where and how big),
// never a name.
import { useEffect, useMemo, useRef, useState } from 'react';
import { localScene, outlineSpan } from '../lib/geo';
import { areaText } from '../lib/measure';
import { formatLatLng } from '../surfaces/describe';
import { spotHalfSpan } from '../lib/spotFrame';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { useMeasure } from '../ui/measure';

const W = 320;
/** The drawing takes the shape of its box, so the sea and land fill it edge to edge (Gate 3, R2-2): no
 * letterbox bands, no straight false coasts. The height is measured; 240 until it is. */
const H_DEFAULT = 240;
const CHINA_CENTRE = { lng: 104, lat: 35.5 };
/** China's half-extents (Lambert units) about CHINA_CENTRE: the whole country always fits. */
const CHINA_HALF = { x: 0.46, y: 0.36 };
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
  footRoom = 0,
}: {
  scope: GeoScope;
  target: GeoUnitRecord;
  units: GeoUnitRecord[];
  context?: RegionGeometry[];
  /** China only: CSS px kept clear at the map's foot (for the answer card), with China drawn in the space above. */
  footRoom?: number;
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
  const scene = useMemo(() => {
    const centre = scope === 'china' ? CHINA_CENTRE : target.labelPoint;
    // China fits the space above the foot room (never less than half the map), and is drawn at its middle.
    const chinaH = scope === 'china' ? Math.max(H / 2, H - footRoom * unit) : H;
    const chinaScale = Math.min(W / (2 * CHINA_HALF.x), chinaH / (2 * CHINA_HALF.y));
    // Drawn on a frame that much taller, then moved up by twice the lift, so land in the foot room is still drawn.
    const lift = (H - chinaH) / 2;
    const frameH = H + 2 * lift;
    const others = units.filter((u) => u.id !== target.id);
    // A remote island's own frame would be open sea (Bermuda, Kiribati: WM, 7 Dec 2026), so it widens
    // until there is land to place it by.
    const halfSpan =
      scope === 'china'
        ? Math.min(W, frameH) / (2 * chinaScale)
        : spotHalfSpan(
            centre,
            Math.min(0.9, Math.max(0.12, outlineSpan(target.outlineGeometry ?? target.geometry) * 1.5)),
            W / H,
            [...context, ...others.map((u) => u.geometry)],
          );
    const { paths, toScreen } = localScene(centre, halfSpan, [target.geometry, ...context, ...others.map((u) => u.geometry)], W, frameH);
    const [targetPath, ...rest] = paths;
    const contextPaths = rest.slice(0, context.length).join('');
    const land = rest.slice(context.length).join('');
    // Ring a place that would be a speck (Singapore, Hong Kong, Macau).
    const nums = targetPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    const small =
      !xs.length || Math.max(...xs) - Math.min(...xs) < 14 || Math.max(...ys) - Math.min(...ys) < 14 || pathArea(targetPath) < SPECK_AREA;
    return { targetPath, contextPaths, land, ring: small ? toScreen(target.labelPoint) : null, lift };
  }, [scope, target, units, context, H, footRoom, unit]);

  const measure = useMeasure();
  // No region name: some are place names ("Hong Kong, Macau and Taiwan", "Australia and New Zealand"),
  // which would hint at an option (Gate 3, R4-1). Position and size are what the picture shows.
  const label = `Map with one place filled in, centred near ${formatLatLng(target.labelPoint)}, about ${areaText(target.areaKm2.value, measure)}.`;

  return (
    <figure className={`spot-map ${scope}`} ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
        <rect width={W} height={H} className="hero-ocean" />
        <g transform={scene.lift ? `translate(0 ${-2 * scene.lift})` : undefined}>
        <path d={scene.contextPaths} className="hero-context" />
        <path d={scene.land} className="hero-land" />
        <path d={scene.targetPath} className="spot-target" />
        {scene.ring ? (
          <>
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13} className="spot-ring-edge" />
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13} className="spot-ring" />
          </>
        ) : null}
        </g>
      </svg>
    </figure>
  );
};
