// The pictures on the public pages: the app's own maps (Quick Pick's, the World's and China's) and outlines, standing
// still. Same projections, shapes and colours, and the same plain grey for land that isn't asked about, which is
// never named. Coordinates are whole numbers, ten to the pixel, to keep the pages small.
import { geometryToFittedPath, localScene, outlineSpan } from '../lib/geo';
import { chinaAlbers, equalEarth } from '../lib/projection';
import { spotHalfSpan } from '../lib/spotFrame';
import type { GeoUnitRecord, Point, RegionGeometry } from '../types';
import type { ScopeData } from './data';

const PX = 10;
const W = 640 * PX;
const H = 480 * PX;

/**
 * A path of straight lines, made smaller: points within `step` px of the last go, and the rest are written as moves.
 * A ring left with no area is dropped or, with `dots`, kept as a dot, for an edge line to draw.
 */
const lighter = (path: string, step: number, dots = false): string =>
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
      if (points.length < 3) return dots ? `M${points[0].join(' ')}h1` : '';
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

/** The ring round a place too small to see, as Quick Pick draws it (components/SpotMap.tsx). */
const Ring = ({ at: [x, y] }: { at: [number, number] }) =>
  ['map-ring-edge', 'map-ring'].map((name) => <circle key={name} className={name} cx={Math.round(x)} cy={Math.round(y)} r={26 * PX} />);

/** Whether a place's shape, as drawn, is too small to see: under 28 px across, or under about 25 px square in all. */
const isSpeck = (path: string): boolean => {
  const [xs, ys]: [number[], number[]] = [[], []];
  let area = 0;
  for (const ring of path.split('Z').filter(Boolean)) {
    const points = ring.slice(1).split('L').map((pair) => pair.split(' ').map(Number));
    area += Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length][1] - y * points[(i + 1) % points.length][0], 0)) / 2;
    for (const [x, y] of points) {
      xs.push(x);
      ys.push(y);
    }
  }
  const across = (all: number[]): number => all.reduce((high, n) => Math.max(high, n), -Infinity) - all.reduce((low, n) => Math.min(low, n), Infinity);
  return !xs.length || across(xs) < 28 * PX || across(ys) < 28 * PX || area < 600 * PX * PX;
};

/** One of the world's places, filled in, and the land around it: as much of it as Quick Pick shows. */
export const PlaceMap = ({ data, unit, label }: { data: ScopeData; unit: GeoUnitRecord; label: string }) => {
  const around = data.units.filter((other) => other !== unit).map((other) => other.geometry);
  const start = Math.min(0.9, Math.max(0.12, outlineSpan(unit.outlineGeometry ?? unit.geometry) * 1.5));
  const reach = spotHalfSpan(unit.labelPoint, start, W / H, [...data.otherLand, ...around]);
  const { paths, toScreen } = localScene(unit.labelPoint, reach, [unit.geometry, ...around, ...data.otherLand], W, H);
  const draw = (from: number, to?: number): string => lighter(paths.slice(from, to).join(''), 0.8);
  return (
    <svg className="page-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <path className="map-other" d={draw(1 + around.length)} />
      <path className="map-land" d={draw(1, 1 + around.length)} />
      <path className="map-here" d={draw(0, 1)} />
      {isSpeck(paths[0]) ? <Ring at={toScreen(unit.labelPoint)} /> : null}
    </svg>
  );
};

/** Every place at once: the world (Equal Earth), or China (Albers), with one of them filled in if it's given. */
export const WholeMap = ({ data, label, here }: { data: ScopeData; label: string; here?: GeoUnitRecord }) => {
  const { forward } = data.scope === 'world' ? equalEarth : chinaAlbers;
  const pad = (data.scope === 'world' ? 4 : 12) * PX;
  const rings = (geometry: RegionGeometry): number[][][] =>
    ((geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as number[][][][]).flat().map((ring) => ring.map(([lng, lat]) => forward(lng, lat)));
  const land = shapesOf(data, data.units).flatMap(rings);
  const [[left, right], [bottom, top]] = [0, 1].map((axis) =>
    land.flat().reduce(([low, high], point) => [Math.min(low, point[axis]), Math.max(high, point[axis])], [Infinity, -Infinity]),
  );
  const scale = (W - 2 * pad) / (right - left);
  const toScreen = ([x, y]: number[]): [number, number] => [pad + (x - left) * scale, pad + (top - y) * scale];
  const path = (all: number[][][]): string => all.map((ring) => `M${ring.map((point) => toScreen(point).join(' ')).join('L')}Z`).join('');
  const target = here ? path(shapesOf(data, [here]).flatMap(rings)) : '';
  return (
    <svg className="page-map" viewBox={`0 0 ${W} ${Math.round((top - bottom) * scale + 2 * pad)}`} role="img" aria-label={label}>
      <path className="map-other" d={lighter(path(otherLand(data).flatMap(rings)), 1)} />
      <path className="map-land" d={lighter(path(land), 1)} />
      {here ? <path className="map-here" d={lighter(target, 1)} /> : null}
      {here && isSpeck(target) ? <Ring at={toScreen(forward(here.labelPoint.lng, here.labelPoint.lat))} /> : null}
    </svg>
  );
};

/** A place's outline alone, as Silhouette shows it: an island drawn whole (Cyprus, Sint Maarten) has its other part in grey here too. */
export const Outline = ({ data, unit, label }: { data: ScopeData; unit: GeoUnitRecord; label: string }) => {
  const { geometry, counted } = data.outlines.get(unit.id) ?? { geometry: unit.outlineGeometry ?? unit.geometry, counted: undefined };
  const draw = (part?: RegionGeometry): string => lighter(geometryToFittedPath(geometry, 280 * PX, 220 * PX, 12 * PX, undefined, part), 0.8, true);
  return (
    <svg className="page-outline" viewBox={`0 0 ${280 * PX} ${220 * PX}`} role="img" aria-label={label}>
      <path className={counted && 'outline-rest'} d={draw()} />
      {counted ? <path d={draw(counted)} /> : null}
    </svg>
  );
};
