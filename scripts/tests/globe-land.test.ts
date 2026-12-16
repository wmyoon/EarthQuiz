// The 3D globe's land (src/surfaces/landBuild.ts): drawn where the map has it, every polygon of it.
// Run by scripts/run-tests.ts.
import { Vector3 } from 'three';
import { decodeGlobe, GlobeShapes } from '../../src/data/globe.ts';
import { buildLandBuffers, GLOBE_RADIUS, landParts } from '../../src/surfaces/landBuild.ts';
import { RegionGeometry } from '../../src/types.ts';
import { TestCase, assert, globeFile } from './harness.ts';

const RESOLUTION = 4; // LAND_RESOLUTION in landLoader.ts
const EARTH_RADIUS_KM = 6371;

/** The shapes the globe draws: at first, the globe file's. */
const TIERS: Array<[name: string, shapes: GlobeShapes]> = [['first land', decodeGlobe(globeFile('world'))]];

type Polygon = { id: string; rings: number[][][] };
/** Every polygon of the data, untouched, in the order landParts gives them. */
const polygonsIn = (shapes: GlobeShapes): Polygon[] => {
  const split = (id: string, geometry: RegionGeometry): Polygon[] =>
    (geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][])).map((rings) => ({ id, rings }));
  return [...[...shapes.units].flatMap(([id, geometry]) => split(id, geometry)), ...shapes.contextLand.flatMap((land) => split(`ctx:${land.name}`, land.geometry))];
};

/** Square kilometres of a polygon on the map, where each edge is a straight line in longitude and latitude. */
const mapArea = (rings: number[][][]): number => {
  const inRing = (ring: number[][]): number => {
    let sum = 0;
    for (let i = 1; i < ring.length; i += 1) {
      const [from, to] = [ring[i - 1], ring[i]].map(([lng, lat]) => [(lng * Math.PI) / 180, (lat * Math.PI) / 180]);
      const turn = to[0] - from[0];
      // The mean height (sine of the latitude) along the edge. Antarctica's step across the map is at the pole itself.
      if (Math.abs(turn) > Math.PI) sum += turn * Math.sign(to[1]);
      else if (Math.abs(to[1] - from[1]) < 1e-9) sum += turn * Math.sin(from[1]);
      else sum += (turn * (Math.cos(from[1]) - Math.cos(to[1]))) / (to[1] - from[1]);
    }
    return Math.abs(sum) * EARTH_RADIUS_KM ** 2;
  };
  return rings.slice(1).reduce((area, hole) => area - inRing(hole), inRing(rings[0]));
};

/** Square kilometres each polygon's triangles cover on the globe, in the same order. */
const drawnAreas = (shapes: GlobeShapes): number[] => {
  const parts = landParts(shapes);
  const land = buildLandBuffers(parts, RESOLUTION);
  const owner = new Int32Array(land.positions.length / 3);
  const seen = new Map<string, number>();
  parts.forEach(({ id }, k) => {
    const nth = seen.get(id) ?? 0;
    seen.set(id, nth + 1);
    const [start, count] = land.ranges.get(id)![nth];
    owner.fill(k, start, start + count);
  });
  const areas = parts.map(() => 0);
  const corner = (i: number): Vector3 => new Vector3().fromArray(land.positions, land.index[i] * 3).divideScalar(GLOBE_RADIUS);
  for (let i = 0; i < land.index.length; i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
    const angle = 2 * Math.atan2(Math.abs(a.dot(b.clone().cross(c))), 1 + a.dot(b) + b.dot(c) + c.dot(a));
    areas[owner[land.index[i]]] += angle * EARTH_RADIUS_KM ** 2;
  }
  return areas;
};

/** How much border the rings have in common, in degrees on the map: the length of every step that turns up again. */
const sharedBorder = (rings: number[][][]): number => {
  const seen = new Set<string>();
  let shared = 0;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i += 1) {
      const step = [ring[i - 1].join(), ring[i].join()].sort().join(' ');
      if (seen.has(step)) shared += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
      seen.add(step);
    }
  }
  return shared;
};

export const globeLandTests: TestCase[] = [
  {
    name: 'The globe’s land follows long borders: no step over half a degree, and neighbours still share every point',
    run: () => {
      for (const [tier, shapes] of TIERS) {
        const rings = landParts(shapes).flatMap((part) => part.rings);
        for (const ring of rings) {
          for (let i = 1; i < ring.length; i += 1) {
            const step = Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
            assert(step < 0.5 + 1e-9 || step > 180, `${tier}: a step of ${step.toFixed(1)}° at ${ring[i].join(', ')}`);
          }
        }
        const before = sharedBorder(polygonsIn(shapes).flatMap((polygon) => polygon.rings));
        const after = sharedBorder(rings);
        assert(before > 1000 && Math.abs(after - before) < 1e-6, `${tier}: ${before.toFixed(1)}° of shared border before, ${after.toFixed(1)}° after`);
      }
    },
  },
  {
    // 42 patches of over 2,000 km² showed as sea until 16 Dec 2026, the largest by the 49th parallel.
    name: 'The globe’s land has no holes: each polygon covers the area it has on the map',
    run: () => {
      for (const [tier, shapes] of TIERS) {
        const drawn = drawnAreas(shapes);
        const wrong = polygonsIn(shapes)
          .map(({ id, rings }, k) => ({ id, off: drawn[k] - mapArea(rings) }))
          .filter(({ off }) => Math.abs(off) > 3000)
          .sort((a, b) => Math.abs(b.off) - Math.abs(a.off));
        assert(!wrong.length, `${tier}: ${wrong.length} polygons, ${wrong.slice(0, 6).map(({ id, off }) => `${id} off by ${Math.round(off)} km²`).join(', ')}`);
      }
    },
  },
];
