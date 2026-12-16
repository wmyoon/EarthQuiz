// Builds the land of the 3D globe: every polygon filled with triangles that follow the sphere, and its outline,
// packed into plain arrays. No three.js objects come out, so it can run in a worker (landWorker.ts) and the result
// can be shared by every globe.
import { Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';
import { GlobeShapes } from '../data/globe';
import { GeoRegistryBundle, RegionGeometry } from '../types';
import { rewindForD3 } from './winding';

/** three-globe's globe radius: its layers and camera all work in these units. */
export const GLOBE_RADIUS = 100;
export type LandPart = { id: string; context: boolean; rings: number[][][] };

/**
 * Positions and indices for the caps; vertex ranges per place id; border segments. Triangles and segments are kept in
 * order of tile: `tiles` says where in `index` and `lines` each one starts, and it ends where the next starts.
 */
export type LandBuffers = {
  positions: Float32Array;
  index: Uint32Array;
  ranges: Map<string, Array<[start: number, count: number]>>;
  contextIds: Set<string>;
  lines: Float32Array;
  tiles: { index: Uint32Array; lines: Uint32Array };
};

/** Tiles of 10° by 10°, so that a globe can draw only the land in sight (landMesh.ts). In rows, from the south. */
export const TILE = 10;
export const TILES_IN_ROW = 360 / TILE;
export const TILE_COUNT = TILES_IN_ROW * (180 / TILE);
const tileAt = (x: number, y: number, z: number): number => {
  const row = Math.floor((90 + (Math.atan2(y, Math.sqrt(x * x + z * z)) * 180) / Math.PI) / TILE);
  const column = Math.floor((180 + (Math.atan2(x, z) * 180) / Math.PI) / TILE);
  return Math.min(row, 180 / TILE - 1) * TILES_IN_ROW + Math.min(column, TILES_IN_ROW - 1);
};

const polygonsOf = (geometry: RegionGeometry): number[][][][] =>
  geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);

/** The furthest apart two points of an outline may be, in degrees on the flat map. */
const MAX_STEP = 0.5;

/**
 * The ring with points added along its long edges. An edge is a straight line on the flat map, and the globe has to
 * follow it: from one end to the other it takes the shortest way instead, which on the 49th parallel runs well inside
 * Canada.
 */
const addPoints = (ring: number[][]): number[][] => {
  const out = [ring[0]];
  for (let i = 1; i < ring.length; i += 1) {
    const from = ring[i - 1];
    const to = ring[i];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // Over half the map's width is Antarctica's step across the pole, from one side of the map to the other.
    const steps = length > 180 ? 1 : Math.ceil(length / MAX_STEP);
    for (let s = 1; s < steps; s += 1) {
      // The same sum from either end, so a neighbour whose ring runs the other way gets the very same points.
      out.push([(from[0] * (steps - s) + to[0] * s) / steps, (from[1] * (steps - s) + to[1] * s) / steps]);
    }
    out.push(to);
  }
  return out;
};

const partsCache = new WeakMap<GlobeShapes, LandPart[]>();
/**
 * One entry per polygon (islands separately), its long edges split. Wound for the sphere, as three-globe's filler needed;
 * `fill` takes either way round.
 */
export const landParts = (shapes: GlobeShapes): LandPart[] => {
  const cached = partsCache.get(shapes);
  if (cached) return cached;
  const parts: LandPart[] = [];
  const add = (id: string, context: boolean, geometry: RegionGeometry): void => {
    for (const rings of polygonsOf(rewindForD3(geometry))) parts.push({ id, context, rings: rings.map(addPoints) });
  };
  for (const [id, geometry] of shapes.units) add(id, false, geometry);
  for (const land of shapes.contextLand) add(`ctx:${land.name}`, true, land.geometry);
  partsCache.set(shapes, parts);
  return parts;
};

/**
 * The shapes answers are scored against, for the globe to draw. Antarctica is never asked about, so the registry hasn't
 * got it: it comes from the globe file, as does any other land only that file has.
 */
export const scoringShapes = ({ units, contextLand = [] }: GeoRegistryBundle, globe: GlobeShapes): GlobeShapes => ({
  scope: 'world',
  units: new Map(units.map((unit) => [unit.id, unit.geometry])),
  contextLand: [...contextLand, ...globe.contextLand.filter(({ name }) => !contextLand.some((land) => land.name === name))],
});

/**
 * Shapes as a worker message: all their numbers in one array, which is handed over rather than copied. With the
 * processor slowed 4×, that holds up the page for 12 ms; sending them as they are took 66.
 */
type PackedLand = [name: string, polygons: number[][]]; // how many points each ring has
export type PackedShapes = { units: PackedLand[]; contextLand: PackedLand[]; numbers: Float64Array };
export const packShapes = ({ units, contextLand }: GlobeShapes): PackedShapes => {
  const rings = [...units.values(), ...contextLand.map((land) => land.geometry)].flatMap((geometry) => polygonsOf(geometry).flat());
  const numbers = new Float64Array(rings.reduce((sum, ring) => sum + ring.length * 2, 0));
  let at = 0;
  for (const ring of rings) {
    for (const point of ring) {
      numbers[at] = point[0];
      numbers[at + 1] = point[1];
      at += 2;
    }
  }
  const pack = (name: string, geometry: RegionGeometry): PackedLand => [name, polygonsOf(geometry).map((polygon) => polygon.map((ring) => ring.length))];
  return { units: [...units].map(([id, geometry]) => pack(id, geometry)), contextLand: contextLand.map(({ name, geometry }) => pack(name, geometry)), numbers };
};
export const unpackShapes = ({ units, contextLand, numbers }: PackedShapes): GlobeShapes => {
  let at = 0;
  const nextPoint = (): number[] => {
    at += 2;
    return [numbers[at - 2], numbers[at - 1]];
  };
  const unpack = (polygons: number[][]): RegionGeometry => ({
    type: 'MultiPolygon',
    coordinates: polygons.map((rings) => rings.map((length) => Array.from({ length }, nextPoint))),
  });
  return {
    scope: 'world',
    units: new Map(units.map(([id, polygons]) => [id, unpack(polygons)])),
    contextLand: contextLand.map(([name, polygons]) => ({ name, geometry: unpack(polygons) })),
  };
};

const toXyz = (lng: number, lat: number, out: number[]): void => {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  out.push(GLOBE_RADIUS * Math.sin(phi) * Math.cos(theta), GLOBE_RADIUS * Math.cos(phi), GLOBE_RADIUS * Math.sin(phi) * Math.sin(theta));
};

/** Border segments for one ring, split so no segment spans more than `resolution` degrees of arc. */
const ringSegments = (ring: number[][], resolution: number, out: number[]): void => {
  const point: number[] = [];
  let prev: number[] | null = null;
  for (const [lng, lat] of ring) {
    point.length = 0;
    toXyz(lng, lat, point);
    if (prev) {
      const [ax, ay, az] = prev;
      const [bx, by, bz] = point;
      const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / (GLOBE_RADIUS * GLOBE_RADIUS)));
      const angle = Math.acos(cos);
      const steps = Math.max(1, Math.ceil(((angle * 180) / Math.PI) / resolution));
      let px = ax;
      let py = ay;
      let pz = az;
      for (let s = 1; s <= steps; s += 1) {
        let x = bx;
        let y = by;
        let z = bz;
        if (s < steps) {
          // Spherical interpolation, so long straight edges follow the globe instead of cutting into it.
          const t = s / steps;
          const sin = Math.sin(angle);
          const wa = Math.sin((1 - t) * angle) / sin;
          const wb = Math.sin(t * angle) / sin;
          x = wa * ax + wb * bx;
          y = wa * ay + wb * by;
          z = wa * az + wb * bz;
        }
        out.push(px, py, pz, x, y, z);
        px = x;
        py = y;
        pz = z;
      }
    }
    prev = [...point];
  }
};

const onGlobe = ([lng, lat]: number[]): Vector3 => {
  const xyz: number[] = [];
  toXyz(lng, lat, xyz);
  return new Vector3().fromArray(xyz);
};

/**
 * One polygon filled with triangles facing outwards, with no edge over `resolution` degrees. It is flattened onto the
 * plane that touches the globe at its middle, where the shortest way between two points is a straight line, so the
 * fill ends exactly at the outline. (Russia reaches furthest, 38° from its middle; the plane could take 90.)
 * three-globe's own filler joined a big country's points without regard to its outline: bays came out as land, and
 * Venezuela's Paraguaná peninsula was cut off from the mainland.
 */
const fill = (rings: number[][][], resolution: number): { points: Vector3[]; triangles: number[] } => {
  const outlines = rings.map((ring) => ring.slice(0, -1).map(onGlobe)); // the last point repeats the first
  const points = outlines.flat();
  const middle = points.reduce((sum, point) => sum.add(point), new Vector3()).normalize();
  const turn = new Quaternion().setFromUnitVectors(middle, new Vector3(0, 0, 1));
  const [outer, ...holes] = outlines.map((ring) =>
    ring.map((point) => {
      const { x, y, z } = point.clone().applyQuaternion(turn);
      return new Vector2(x / z, y / z);
    }),
  );
  // A triangle is flat, so a wide one sinks into the globe until the sea covers it: long edges are cut in half. Both
  // triangles on an edge use the same halfway point, or a crack would open between them. An outline's own edges are
  // never long enough to be cut, so neighbours still meet.
  const limit = GLOBE_RADIUS ** 2 * Math.cos((resolution * Math.PI) / 180);
  const halfway = new Map<string, number>();
  const triangles: number[] = [];
  const add = (a: number, b: number, c: number): void => {
    const [ab, bc, ca] = [points[a].dot(points[b]), points[b].dot(points[c]), points[c].dot(points[a])];
    if (Math.min(ab, bc, ca) >= limit) triangles.push(a, b, c);
    else if (ab > Math.min(bc, ca)) add(b, c, a); // until its longest edge is a to b
    else {
      const edge = `${Math.min(a, b)} ${Math.max(a, b)}`;
      const half = halfway.get(edge) ?? points.push(points[a].clone().add(points[b]).setLength(GLOBE_RADIUS)) - 1;
      halfway.set(edge, half);
      add(a, half, c);
      add(half, b, c);
    }
  };
  for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes)) add(a, b, c);
  return { points, triangles };
};

/** Puts pieces of `size` numbers each in order of tile, and says where each tile starts. */
const sortByTile = <T extends Uint32Array | Float32Array>(pieces: T, size: number, tileOf: (at: number) => number): { sorted: T; starts: Uint32Array } => {
  const tiles = new Uint16Array(pieces.length / size);
  const starts = new Uint32Array(TILE_COUNT + 1);
  for (let i = 0; i < tiles.length; i += 1) {
    tiles[i] = tileOf(i * size);
    starts[tiles[i] + 1] += size;
  }
  for (let tile = 0; tile < TILE_COUNT; tile += 1) starts[tile + 1] += starts[tile];
  const sorted = pieces.slice() as T;
  const next = starts.slice();
  for (let i = 0; i < tiles.length; i += 1) {
    for (let k = 0; k < size; k += 1) sorted[next[tiles[i]] + k] = pieces[i * size + k];
    next[tiles[i]] += size;
  }
  return { sorted, starts };
};

/** The last step of a build: a triangle or a border segment goes in the tile that its middle is in. */
const inTiles = (land: Omit<LandBuffers, 'tiles'>): LandBuffers => {
  const { positions: p, index, lines } = land;
  const triangles = sortByTile(index, 3, (at) => {
    const a = index[at] * 3;
    const b = index[at + 1] * 3;
    const c = index[at + 2] * 3;
    return tileAt(p[a] + p[b] + p[c], p[a + 1] + p[b + 1] + p[c + 1], p[a + 2] + p[b + 2] + p[c + 2]);
  });
  const segments = sortByTile(lines, 6, (at) => tileAt(lines[at] + lines[at + 3], lines[at + 1] + lines[at + 4], lines[at + 2] + lines[at + 5]));
  return { ...land, index: triangles.sorted, lines: segments.sorted, tiles: { index: triangles.starts, lines: segments.starts } };
};

/**
 * Fills these parts and draws their borders (the slow step: on an M1 Max, ~0.06 s for the first land and ~0.13 s for
 * the sharper).
 */
export const buildLandBuffers = (parts: LandPart[], resolution: number): LandBuffers => {
  const positions: number[] = [];
  const index: number[] = [];
  const lines: number[] = [];
  const ranges = new Map<string, Array<[number, number]>>();
  const contextIds = new Set<string>();
  for (const part of parts) {
    const { points, triangles } = fill(part.rings, resolution);
    const base = positions.length / 3;
    for (const { x, y, z } of points) positions.push(x, y, z);
    for (const point of triangles) index.push(base + point);
    const list = ranges.get(part.id) ?? [];
    list.push([base, points.length]);
    ranges.set(part.id, list);
    if (part.context) contextIds.add(part.id);
    for (const ring of part.rings) ringSegments(ring, resolution, lines);
  }
  return inTiles({ positions: new Float32Array(positions), index: new Uint32Array(index), ranges, contextIds, lines: new Float32Array(lines) });
};

/**
 * The same buffers as buildLandBuffers(those parts) gives, for some places only, cut from buffers already built
 * for all of them (the world's, from the worker). No triangulating, so it is quick on the main thread (audit P-02,
 * 13 Dec 2026: the Passport built its stamped places afresh each time). Each part's triangles use only its own
 * vertices, so they move across with them; the borders are redrawn, which is cheap.
 */
export const sliceLandBuffers = (all: LandBuffers, parts: LandPart[], ids: Set<string>, resolution: number): LandBuffers => {
  const spans = [...ids].flatMap((id) => all.ranges.get(id) ?? []).sort((a, b) => a[0] - b[0]);
  const vertexCount = all.positions.length / 3;
  const moved = new Int32Array(vertexCount).fill(-1);
  const positions = new Float32Array(spans.reduce((sum, [, count]) => sum + count, 0) * 3);
  const ranges = new Map<string, Array<[number, number]>>();
  const owner = new Map(spans.map(([start]) => [start, ''] as [number, string]));
  for (const id of ids) for (const [start] of all.ranges.get(id) ?? []) owner.set(start, id);
  let next = 0;
  for (const [start, count] of spans) {
    positions.set(all.positions.subarray(start * 3, (start + count) * 3), next * 3);
    for (let v = 0; v < count; v += 1) moved[start + v] = next + v;
    const id = owner.get(start)!;
    const list = ranges.get(id) ?? [];
    list.push([next, count]);
    ranges.set(id, list);
    next += count;
  }
  const index: number[] = [];
  for (let i = 0; i < all.index.length; i += 1) {
    const to = moved[all.index[i]];
    if (to >= 0) index.push(to);
  }
  const lines: number[] = [];
  for (const part of parts) if (ids.has(part.id)) for (const ring of part.rings) ringSegments(ring, resolution, lines);
  const contextIds = new Set([...ids].filter((id) => all.contextIds.has(id) && ranges.has(id)));
  return inTiles({ positions, index: new Uint32Array(index), ranges, contextIds, lines: new Float32Array(lines) });
};

/** LandBuffers as a worker message: typed arrays are transferred, the rest is cloned. */
export type LandMessage = Omit<LandBuffers, 'ranges' | 'contextIds'> & { ranges: Array<[string, Array<[number, number]>]>; contextIds: string[] };
export const toMessage = (b: LandBuffers): LandMessage => ({ ...b, ranges: [...b.ranges], contextIds: [...b.contextIds] });
