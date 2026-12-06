// Spot it's map (Phase 3g): one place filled in, the land around it plain, nothing labelled. World maps
// are local (framed on the place, at least ~750 km either side); China shows the whole country. A place
// too small to see gets a ring. The text alternative gives what the picture shows (where and how big),
// never a name.
import { useMemo } from 'react';
import { localScene, outlineSpan } from '../lib/geo';
import { formatNumber } from '../lib/strings';
import { formatLatLng } from '../surfaces/describe';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';

const W = 320;
/** Landscape on wide screens; portrait on phones for World's local maps, so the map fills the screen
 * (Gate 3, R1-5). China's whole-country map stays landscape (portrait would crop it). */
const H_WIDE = 240;
const H_PORTRAIT = 420;
const CHINA_CENTRE = { lng: 104, lat: 35.5 };

export const SpotMap = ({
  scope,
  target,
  units,
  context = [],
  regionName,
}: {
  scope: GeoScope;
  target: GeoUnitRecord;
  units: GeoUnitRecord[];
  context?: RegionGeometry[];
  /** The place's region, for the text alternative ("Western Africa"). */
  regionName: string;
}) => {
  const portrait = scope === 'world' && typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 520px)').matches);
  const H = portrait ? H_PORTRAIT : H_WIDE;
  const scene = useMemo(() => {
    const centre = scope === 'china' ? CHINA_CENTRE : target.labelPoint;
    const halfSpan = scope === 'china' ? 0.33 : Math.min(0.9, Math.max(0.12, outlineSpan(target.outlineGeometry ?? target.geometry) * 1.5));
    const others = units.filter((u) => u.id !== target.id);
    const { paths, toScreen } = localScene(centre, halfSpan, [target.geometry, ...context, ...others.map((u) => u.geometry)], W, H);
    const [targetPath, ...rest] = paths;
    const contextPaths = rest.slice(0, context.length).join('');
    const land = rest.slice(context.length).join('');
    // Ring a place that would be a speck (Singapore, Hong Kong, Macau).
    const nums = targetPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    const small = !xs.length || Math.max(...xs) - Math.min(...xs) < 14 || Math.max(...ys) - Math.min(...ys) < 14;
    return { targetPath, contextPaths, land, ring: small ? toScreen(target.labelPoint) : null };
  }, [scope, target, units, context, H]);

  const label = `Map with one place filled in: in ${regionName}, centred near ${formatLatLng(target.labelPoint)}, about ${formatNumber(
    target.areaKm2.value,
  )} km².`;

  return (
    <figure className="spot-map">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <rect width={W} height={H} className="hero-ocean" />
        <path d={scene.contextPaths} className="hero-context" />
        <path d={scene.land} className="hero-land" />
        <path d={scene.targetPath} className="spot-target" />
        {scene.ring ? (
          <>
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13} className="spot-ring-edge" />
            <circle cx={scene.ring[0]} cy={scene.ring[1]} r={13} className="spot-ring" />
          </>
        ) : null}
      </svg>
    </figure>
  );
};
