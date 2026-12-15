// The pictures on the public pages: the app's own maps (Name It's, and Passport's of China) and outlines, standing
// still. Same projections, shapes and colours, and the same plain grey for land that isn't asked about, which is
// never named. Coordinates are whole numbers, ten to the pixel, to keep the pages small.
import { geometryToFittedPath, localScene } from '../lib/geo';
import { chinaAlbers, equalEarth } from '../lib/projection';
import type { GeoScope, GeoUnitRecord, Point, RegionGeometry } from '../types';
import type { ScopeData } from './data';

const PX = 10;
const W = 640 * PX;
const H = 480 * PX;

/** A path of straight lines, made smaller: points within `step` px of the last go, and the rest are written as moves. */
const lighter = (path: string, step: number): string =>
  path
    .split('Z')
    .map((ring) => ring.trim())
    .filter(Boolean)
    .map((ring) => {
      const points: number[][] = [];
      for (const pair of ring.slice(1).split('L')) {
        const [x, y] = pair.split(' ').map((n) => Math.round(Number(n)));
        const last = points[points.length - 1];
        if (!last || Math.abs(x - last[0]) >= step * PX || Math.abs(y - last[1]) >= step * PX) points.push([x, y]);
      }
      if (points.length < 3) return '';
      const moves = points.slice(1).map(([x, y], i) => `${x - points[i][0]} ${y - points[i][1]}`);
      return `M${points[0].join(' ')}l${moves.join(' ')}z`.replace(/ -/g, '-');
    })
    .join('');

const shapesOf = ({ shapes }: ScopeData, units: GeoUnitRecord[]): RegionGeometry[] => units.flatMap((unit) => shapes.units.get(unit.id) ?? []);
/** Land that isn't asked about (data/globe.ts, contextLand). */
const otherLand = ({ shapes }: ScopeData): RegionGeometry[] => shapes.contextLand.map((land) => land.geometry);

/** Where a region's map is centred, and how far it reaches north and south of there, in km. */
export type Frame = { centre: Point; reach: number };
const EARTH_KM = 6371;
/** A place drawn smaller than this, in square pixels, is marked with a dot. */
const SPECK = 40;

/** One region: its places filled in, and the land around them plain. */
export const RegionMap = ({ data, places, frame, label }: { data: ScopeData; places: GeoUnitRecord[]; frame: Frame; label: string }) => {
  const here = shapesOf(data, places);
  const around = shapesOf(data, data.units.filter((unit) => !places.includes(unit)));
  const { paths, toScreen } = localScene(frame.centre, frame.reach / EARTH_KM, [...here, ...around, ...otherLand(data)], W, H);
  const draw = (from: number, to?: number): string => lighter(paths.slice(from, to).join(''), 0.8);
  const pxPerKm = H / PX / (2 * frame.reach);
  return (
    <svg className="page-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <path className="map-other" d={draw(here.length + around.length)} />
      <path className="map-land" d={draw(here.length, here.length + around.length)} />
      <path className="map-here" d={draw(0, here.length)} />
      {places
        .filter((unit) => unit.areaKm2.value * pxPerKm ** 2 < SPECK)
        .map((unit) => {
          const [x, y] = toScreen(unit.labelPoint).map(Math.round);
          return <circle key={unit.id} className="map-here" cx={x} cy={y} r={4.5 * PX} />;
        })}
    </svg>
  );
};

/** Every place at once: the world (Equal Earth), or China (Albers). */
export const WholeMap = ({ data, scope, label }: { data: ScopeData; scope: GeoScope; label: string }) => {
  const { forward } = scope === 'world' ? equalEarth : chinaAlbers;
  const pad = (scope === 'world' ? 4 : 12) * PX;
  const rings = (geometry: RegionGeometry): number[][][] =>
    ((geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as number[][][][]).flat().map((ring) => ring.map(([lng, lat]) => forward(lng, lat)));
  const land = shapesOf(data, data.units).flatMap(rings);
  const [[left, right], [bottom, top]] = [0, 1].map((axis) =>
    land.flat().reduce(([low, high], point) => [Math.min(low, point[axis]), Math.max(high, point[axis])], [Infinity, -Infinity]),
  );
  const scale = (W - 2 * pad) / (right - left);
  const draw = (all: number[][][]): string =>
    lighter(all.map((ring) => `M${ring.map(([x, y]) => `${pad + (x - left) * scale} ${pad + (top - y) * scale}`).join('L')}Z`).join(''), 1);
  return (
    <svg className="page-map" viewBox={`0 0 ${W} ${Math.round((top - bottom) * scale + 2 * pad)}`} role="img" aria-label={label}>
      <path className="map-other" d={draw(otherLand(data).flatMap(rings))} />
      <path className="map-land" d={draw(land)} />
    </svg>
  );
};

/** A place's outline alone, as Silhouette shows it. */
export const Outline = ({ unit, label }: { unit: GeoUnitRecord; label: string }) => (
  <svg className="page-outline" viewBox={`0 0 ${280 * PX} ${220 * PX}`} role="img" aria-label={label}>
    <path d={lighter(geometryToFittedPath(unit.outlineGeometry ?? unit.geometry, 280 * PX, 220 * PX, 12 * PX), 0.8)} />
  </svg>
);
