// The 3D globe's land (src/surfaces/landBuild.ts): drawn where the map has it, and nowhere else.
// Run by scripts/run-tests.ts.
import { Vector3 } from 'three';
import { decodeGlobe, GlobeShapes } from '../../src/data/globe.ts';
import { buildLandBuffers, GLOBE_RADIUS, LandBuffers, LandPart, landParts, packShapes, scoringShapes, sliceLandBuffers, unpackShapes } from '../../src/surfaces/landBuild.ts';
import { LAND_RESOLUTION } from '../../src/surfaces/landLoader.ts';
import { LAND_ALTITUDE, LandLayer, RAISED_ALTITUDE } from '../../src/surfaces/landMesh.ts';
import { RegionGeometry } from '../../src/types.ts';
import { TestCase, assert, assertEqual, globeFile, realWorld } from './harness.ts';

const EARTH_RADIUS_KM = 6371;

type Triangle = [Vector3, Vector3, Vector3];
/** The land as built, and the triangles of each polygon, in the order landParts gives them. */
type Tier = { name: string; shapes: GlobeShapes; parts: LandPart[]; land: LandBuffers; triangles: Triangle[][] };

const build = (name: string, shapes: GlobeShapes): Tier => {
  const parts = landParts(shapes);
  const land = buildLandBuffers(parts, LAND_RESOLUTION);
  const points = Array.from({ length: land.positions.length / 3 }, (_, v) => new Vector3().fromArray(land.positions, v * 3));
  const owner = new Int32Array(points.length);
  const seen = new Map<string, number>();
  parts.forEach(({ id }, k) => {
    const nth = seen.get(id) ?? 0;
    seen.set(id, nth + 1);
    const [start, count] = land.ranges.get(id)![nth];
    owner.fill(k, start, start + count);
  });
  const triangles: Triangle[][] = parts.map(() => []);
  for (let i = 0; i < land.index.length; i += 3) {
    const [a, b, c] = land.index.subarray(i, i + 3);
    triangles[owner[a]].push([points[a], points[b], points[c]]);
  }
  return { name, shapes, parts, land, triangles };
};

/** The land a globe starts with, and the sharper land that takes over. Built once, when the first test asks. */
let built: Tier[] | null = null;
const tiers = (): Tier[] => {
  if (!built) {
    const globe = decodeGlobe(globeFile('world'));
    built = [build('first land', globe), build('sharper land', scoringShapes(realWorld, globe))];
  }
  return built;
};

/** Every polygon of the data, untouched, in the order landParts gives them. */
const polygonsIn = (shapes: GlobeShapes): number[][][][] => {
  const split = (geometry: RegionGeometry): number[][][][] =>
    geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  return [...[...shapes.units.values()].flatMap(split), ...shapes.contextLand.flatMap((land) => split(land.geometry))];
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

/** Square kilometres of a triangle on the globe; negative if it faces inwards. */
const areaOf = ([a, b, c]: Triangle): number => {
  const r2 = GLOBE_RADIUS ** 2;
  return 2 * Math.atan2(a.dot(b.clone().cross(c)) / GLOBE_RADIUS ** 3, 1 + (a.dot(b) + b.dot(c) + c.dot(a)) / r2) * EARTH_RADIUS_KM ** 2;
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
      for (const { name, shapes, parts } of tiers()) {
        const rings = parts.flatMap((part) => part.rings);
        for (const ring of rings) {
          for (let i = 1; i < ring.length; i += 1) {
            const step = Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
            assert(step < 0.5 + 1e-9 || step > 180, `${name}: a step of ${step.toFixed(1)}° at ${ring[i].join(', ')}`);
          }
        }
        const before = sharedBorder(polygonsIn(shapes).flat());
        const after = sharedBorder(rings);
        assert(before > 1000 && Math.abs(after - before) < 1e-6, `${name}: ${before.toFixed(1)}° of shared border before, ${after.toFixed(1)}° after`);
      }
    },
  },
  {
    // It once drew 42 patches of over 2,000 km² as sea, and filled in bays elsewhere.
    name: 'The globe’s land has no holes and covers no sea: each polygon is filled to its outline, with the area it has on the map',
    run: () => {
      for (const { name, shapes, parts, land, triangles } of tiers()) {
        const wrong = polygonsIn(shapes)
          .map((rings, k) => ({ id: parts[k].id, off: triangles[k].reduce((sum, triangle) => sum + areaOf(triangle), 0) - mapArea(rings) }))
          .filter(({ off }) => Math.abs(off) > 250)
          .sort((a, b) => Math.abs(b.off) - Math.abs(a.off));
        assert(!wrong.length, `${name}: ${wrong.length} polygons, ${wrong.slice(0, 6).map(({ id, off }) => `${id} off by ${Math.round(off)} km²`).join(', ')}`);
        // Exactly to its outline: an edge that only one of its triangles uses has a border line on it. Any other would
        // be the rim of a hole, a bay filled in, or a crack.
        const at = (point: Vector3): string => point.toArray().join();
        const borders = new Set<string>();
        for (let i = 0; i < land.lines.length; i += 6) {
          const [from, to] = [land.lines.subarray(i, i + 3).join(), land.lines.subarray(i + 3, i + 6).join()];
          borders.add(`${from} ${to}`).add(`${to} ${from}`);
        }
        triangles.forEach((list, k) => {
          const edges = new Set(list.flatMap(([a, b, c]) => [`${at(a)} ${at(b)}`, `${at(b)} ${at(c)}`, `${at(c)} ${at(a)}`]));
          for (const edge of edges) {
            const [from, to] = edge.split(' ');
            assert(from === to || edges.has(`${to} ${from}`) || borders.has(edge), `${name}: ${parts[k].id} has land on one side only of an edge with no border`);
          }
        });
      }
    },
  },
  {
    // The land floats 0.4% above the sea, and a triangle over about 10° wide sinks below that in the middle.
    name: 'No part of the globe’s land dips under the sea or faces inwards, however big the country',
    run: () => {
      for (const { name, parts, triangles } of tiers()) {
        triangles.forEach((list, k) => {
          for (const triangle of list) {
            const [a, b, c] = triangle;
            // The centre, and the middle of each edge, which is lower still in a thin triangle.
            const heights = [[a, b, c], [a, b], [b, c], [c, a]].map((corners) => corners.reduce((sum, p) => sum.add(p), new Vector3()).length() / corners.length);
            const lowest = Math.min(...heights) * (1 + LAND_ALTITUDE);
            assert(lowest >= GLOBE_RADIUS, `${name}: ${parts[k].id} dips to ${lowest.toFixed(2)}, under the sea at ${GLOBE_RADIUS}`);
            // Slivers with no width to speak of can come out either way when rounded.
            assert(areaOf(triangle) > -0.1, `${name}: ${parts[k].id} has ${areaOf(triangle).toFixed(2)} km² facing inwards`);
          }
        });
      }
    },
  },
  {
    name: 'The globe’s land at known spots: the South Pole, both sides of the 180° line, the 49th parallel, Paraguaná',
    run: () => {
      for (const { name, parts, triangles } of tiers()) {
        const placesAt = (lat: number, lng: number): string => {
          const up = new Vector3().setFromSphericalCoords(1, ((90 - lat) * Math.PI) / 180, (lng * Math.PI) / 180);
          const covers = ([a, b, c]: Triangle): boolean => [[a, b], [b, c], [c, a]].every(([from, to]) => up.dot(from.clone().cross(to)) >= 0);
          return [...new Set(parts.filter((_, k) => triangles[k].some(covers)).map((part) => part.id))].join(' and ') || 'sea';
        };
        for (const [lat, lng, expected] of [
          [-89.9, 0, 'ctx:Antarctica'], [-89.9, 90, 'ctx:Antarctica'], [-89.9, -90, 'ctx:Antarctica'], [-89.9, 179.9, 'ctx:Antarctica'], [-89.9, -179.9, 'ctx:Antarctica'],
          [67, 179.9, 'RUS'], [67, -179.9, 'RUS'], [71.1, 179.8, 'RUS'], [71.1, -179.8, 'RUS'], [70, 179.9, 'sea'], [70, -179.9, 'sea'],
          [-16.5, 179.95, 'FJI'], [-16.8, -179.9, 'FJI'], [-17.5, 179.9, 'sea'], [-17.5, -179.9, 'sea'],
          [49.05, -113.9, 'CAN'], [48.95, -113.9, 'USA'], [11.7, -70.1, 'VEN'],
        ] as const) assertEqual(placesAt(lat, lng), expected, `${name}: at ${lat}, ${lng}`);
      }
    },
  },
  {
    name: 'A place cut from the globe’s land, as the answer is when it rises, is exactly what building it alone gives',
    run: () => {
      for (const { name, shapes, land } of tiers()) {
        for (const id of ['CAN', 'RUS', 'FJI', 'FRA', 'ctx:Antarctica']) {
          const alone = landParts({
            ...shapes,
            units: new Map([...shapes.units].filter(([unit]) => unit === id)),
            contextLand: shapes.contextLand.filter((context) => `ctx:${context.name}` === id),
          });
          const cut = sliceLandBuffers(land, alone, new Set([id]), LAND_RESOLUTION);
          const whole = buildLandBuffers(alone, LAND_RESOLUTION);
          const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length > 0 && a.length === b.length && Array.from(a).every((v, i) => v === b[i]);
          assert(same(cut.positions, whole.positions) && same(cut.index, whole.index) && same(cut.lines, whole.lines), `${name}: ${id} differs`);
          assertEqual(JSON.stringify([...cut.ranges]), JSON.stringify([...whole.ranges]), `${name}: ${id}'s ranges`);
        }
      }
    },
  },
  {
    name: 'The sharper land is drawn from the very shapes answers are scored against, plus Antarctica, and they reach the worker unchanged',
    run: () => {
      const [first, sharper] = tiers();
      for (const unit of realWorld.units) assert(sharper.shapes.units.get(unit.id) === unit.geometry, `${unit.id} is the scored shape`);
      const places = (tier: Tier): string => [...tier.shapes.units.keys()].sort().join(', ');
      assertEqual(places(sharper), places(first), 'the same places');
      const others = (tier: Tier): string => tier.shapes.contextLand.map((land) => land.name).sort().join(', ');
      assertEqual(others(sharper), others(first), 'and the same land outside the quiz, Antarctica included');
      assertEqual(JSON.stringify(landParts(unpackShapes(packShapes(sharper.shapes)))), JSON.stringify(sharper.parts), 'packed and unpacked');
    },
  },
  {
    name: 'An answer’s rise carries on when the sharper land takes over: its new copy starts as high as the old one had got, and never sinks back',
    run: () => {
      const browser = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
      const { requestAnimationFrame, cancelAnimationFrame } = browser;
      let nextFrame = (_now: number): void => undefined;
      const ask = (step: typeof nextFrame): number => {
        nextFrame = step;
        return 1;
      };
      Object.assign(browser, { requestAnimationFrame: ask, cancelAnimationFrame: () => undefined });
      try {
        const [{ land, parts }] = tiers();
        const answer = sliceLandBuffers(land, parts, new Set(['JPN']), LAND_RESOLUTION);
        const begunAgo = (ms: number): (() => number) => {
          const layer = new LandLayer(answer, () => '#990f3d', '#1d2b3a');
          layer.raise(RAISED_ALTITUDE, 400, performance.now() - ms);
          return () => layer.group.children[0].scale.x - 1;
        };
        const near = (height: number, expected: number, what: string): void => assert(Math.abs(height - expected) < 4e-4, `${what}: ${height}`);
        near(begunAgo(0)(), LAND_ALTITUDE, 'just begun');
        near(begunAgo(5000)(), RAISED_ALTITUDE, 'long since up');
        const halfWay = begunAgo(200);
        near(halfWay(), (LAND_ALTITUDE + RAISED_ALTITUDE) / 2, 'half way');
        const height = halfWay();
        nextFrame(performance.now() - 100); // a frame whose clock is behind
        assertEqual(halfWay(), height, 'no lower than it was');
        nextFrame(performance.now() + 400);
        near(halfWay(), RAISED_ALTITUDE, 'then all the way up');
      } finally {
        Object.assign(browser, { requestAnimationFrame, cancelAnimationFrame });
      }
    },
  },
];
