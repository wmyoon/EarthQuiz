#!/usr/bin/env node
// Produces lightweight registries for the browser from the full-resolution build outputs.
//
// Topology-preserving simplification (the TopoJSON approach, no dependencies):
//   1. Borders are split into arcs at junctions (points where the set of neighbouring shapes changes).
//   2. Each arc is simplified ONCE (Douglas–Peucker, tolerance in km) and reused, reversed if needed,
//      by every shape that shares it, so neighbours keep identical borders: no gaps, no overlaps.
//   3. Tolerance shrinks for small shapes and small islands, so micro-states and atolls keep their form.
//   4. Only tiny islets are dropped, and every unit keeps at least its largest KEEP_TOP polygons.
//
//   node scripts/simplify-registries.mjs
//
// Reads  public/data/country-registry.json, public/data/prc-province-registry.json
// Writes public/data/country-registry.min.json, public/data/prc-province-registry.min.json
// (plain GeoJSON shapes; encode-registries.mjs then stores them as shared arcs, see build:data:min)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DATA_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/data');
const KM_PER_DEG = 111.195;
const KEEP_TOP = 40;

const rad = (d) => (d * Math.PI) / 180;
export let precision = 1e4; // 1e4 ~ 11 m; China uses 1e5 (~1 m) because its coast has spikes narrower than 11 m
const round = (n) => Math.round(n * precision) / precision;
export const keyOf = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;

/** Point-to-segment distance in km, in a local frame scaled at the point's latitude. */
const distKm = (p, a, b) => {
  const k = Math.cos(rad(p[1]));
  const ax = (a[0] - p[0]) * k;
  const ay = a[1] - p[1];
  const bx = (b[0] - p[0]) * k;
  const by = b[1] - p[1];
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
  return Math.hypot(ax + t * dx, ay + t * dy) * KM_PER_DEG;
};

/**
 * Douglas–Peucker with both endpoints fixed. `epsKm` may be a number or a function of the point,
 * so refinement can be local (a point is kept when distance / local tolerance is the largest and > 1).
 */
const douglasPeucker = (points, epsKm) => {
  const epsAt = typeof epsKm === 'function' ? epsKm : () => epsKm;
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i += 1) {
      const d = distKm(points[i], points[s], points[e]) / epsAt(points[i]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx !== -1 && max > 1) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
};

const bboxDiagKm = (points) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const k = Math.cos(rad((minY + maxY) / 2));
  return Math.hypot((maxX - minX) * k, maxY - minY) * KM_PER_DEG;
};

/** Ring area in km² (sinusoidal, equal-area). */
export const ringAreaKm2 = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = rad(ring[i][0]) * Math.cos(rad(ring[i][1]));
    const xj = rad(ring[j][0]) * Math.cos(rad(ring[j][1]));
    a += (xj + xi) * (rad(ring[j][1]) - rad(ring[i][1]));
  }
  return Math.abs(a / 2) * 6371 * 6371;
};

export const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

/** Drops the closing duplicate so rings are cyclic point lists. */
export const openRing = (ring) => {
  const pts = ring.slice();
  if (pts.length > 1 && keyOf(pts[0]) === keyOf(pts[pts.length - 1])) pts.pop();
  return pts;
};

// Refinement zones: grid cells (0.05°) where a previous pass produced a self-intersection.
// Arcs touching a zone are re-simplified with a tolerance halved per refinement level.
const ZONE = 0.05;
export const ZONE_DEG = ZONE;
export const zoneKey = (p) => `${Math.floor(p[0] / ZONE)},${Math.floor(p[1] / ZONE)}`;

export const simplifyCollection = (shapes, { epsKm, relEps, minIslandKm2, keepTop = KEEP_TOP, microStateKm2 = 5_000 }, zones = new Map()) => {
  // shapes: [{ geometry }] (quizzable units and context land together, so shared borders match)
  const owners = new Map(); // vertex key -> Set(shape index)
  const neighbours = new Map(); // vertex key -> Set(adjacent vertex keys)
  const unitDiag = shapes.map((s) => bboxDiagKm(polysOf(s.geometry).flatMap((poly) => poly[0])));

  shapes.forEach((shape, si) => {
    for (const poly of polysOf(shape.geometry)) {
      for (const ring of poly) {
        const pts = openRing(ring);
        const keys = pts.map(keyOf);
        keys.forEach((k, i) => {
          if (!owners.has(k)) owners.set(k, new Set());
          owners.get(k).add(si);
          if (!neighbours.has(k)) neighbours.set(k, new Set());
          neighbours.get(k).add(keys[(i + 1) % keys.length]);
          neighbours.get(k).add(keys[(i - 1 + keys.length) % keys.length]);
        });
      }
    }
  });

  const isJunction = (k) => neighbours.get(k).size > 2;
  const arcCache = new Map();
  let before = 0;
  let after = 0;

  const arcEps = (pts) => {
    // Tolerance for a shared arc depends only on the arc's owners, so every owner gets the same result.
    const mid = keyOf(pts[Math.floor(pts.length / 2)]);
    const ownerSizes = [...(owners.get(mid) ?? [])].map((si) => unitDiag[si]);
    const smallest = ownerSizes.length ? Math.min(...ownerSizes) : bboxDiagKm(pts);
    const base = Math.min(epsKm, smallest * relEps);
    // Local refinement: tolerance halves per level only inside zones where crossings occurred.
    return zones.size ? (p) => base / 2 ** (zones.get(zoneKey(p)) ?? 0) : base;
  };

  const simplifyArc = (pts) => {
    const k0 = keyOf(pts[0]);
    const k1 = keyOf(pts[1]);
    const kn = keyOf(pts[pts.length - 1]);
    const kn1 = keyOf(pts[pts.length - 2]);
    const fwd = `${k0}|${k1}|${kn}|${pts.length}`;
    const rev = `${kn}|${kn1}|${k0}|${pts.length}`;
    const reversed = rev < fwd;
    const key = reversed ? rev : fwd;
    if (!arcCache.has(key)) {
      const canonical = reversed ? pts.slice().reverse() : pts;
      arcCache.set(key, douglasPeucker(canonical, arcEps(canonical)));
    }
    const result = arcCache.get(key);
    return reversed ? result.slice().reverse() : result;
  };

  const simplifyClosedRing = (pts) => {
    // Junction-free ring (island, enclave, or a ring identical in two shapes): start at the smallest key
    // and fix orientation so identical rings in two shapes simplify identically.
    let start = 0;
    pts.forEach((p, i) => {
      if (keyOf(p) < keyOf(pts[start])) start = i;
    });
    let ring = [...pts.slice(start), ...pts.slice(0, start)];
    const clockwise = (() => {
      let s = 0;
      for (let i = 0; i < ring.length; i += 1) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        s += (b[0] - a[0]) * (b[1] + a[1]);
      }
      return s > 0;
    })();
    if (!clockwise) ring = [ring[0], ...ring.slice(1).reverse()];
    const ringEps = arcEps(ring);
    const cap = bboxDiagKm(ring) * 0.01;
    const eps = typeof ringEps === 'function' ? (p) => Math.min(ringEps(p), cap) : Math.min(ringEps, cap);
    let far = 1;
    let farD = -1;
    ring.forEach((p, i) => {
      const d = Math.hypot((p[0] - ring[0][0]) * Math.cos(rad(p[1])), p[1] - ring[0][1]);
      if (d > farD) {
        farD = d;
        far = i;
      }
    });
    const a = douglasPeucker(ring.slice(0, far + 1), eps);
    const b = douglasPeucker([...ring.slice(far), ring[0]], eps);
    let out = [...a, ...b.slice(1, -1)];
    if (out.length < 3) out = ring.length <= 6 ? ring : [ring[0], ring[Math.floor(ring.length / 3)], ring[Math.floor((2 * ring.length) / 3)]];
    if (!clockwise) out = [out[0], ...out.slice(1).reverse()];
    return out;
  };

  const simplifyRing = (ring) => {
    const pts = openRing(ring);
    before += pts.length;
    const junctionIdx = pts.findIndex((p) => isJunction(keyOf(p)));
    let out;
    if (junctionIdx === -1) {
      out = simplifyClosedRing(pts);
    } else {
      const rotated = [...pts.slice(junctionIdx), ...pts.slice(0, junctionIdx), pts[junctionIdx]];
      out = [rotated[0]];
      let arcStart = 0;
      for (let i = 1; i < rotated.length; i += 1) {
        if (i === rotated.length - 1 || isJunction(keyOf(rotated[i]))) {
          const arc = simplifyArc(rotated.slice(arcStart, i + 1));
          out.push(...arc.slice(1));
          arcStart = i;
        }
      }
      out.pop(); // closing point re-added below
      if (out.length < 3) out = pts.length <= 6 ? pts : [...out, pts[Math.floor(pts.length / 2)]];
    }
    const closed = [...out, out[0]].map(([x, y]) => [round(x), round(y)]);
    after += closed.length - 1;
    return closed;
  };

  const isShared = (ring) => openRing(ring).some((p) => (owners.get(keyOf(p))?.size ?? 0) > 1);

  const result = shapes.map((shape) => {
    const polys = polysOf(shape.geometry);
    const areas = polys.map((poly) => ringAreaKm2(poly[0]));
    const topN = new Set(
      areas
        .map((a, i) => [a, i])
        .sort((x, y) => y[0] - x[0])
        .slice(0, keepTop)
        .map(([, i]) => i),
    );
    // Small island states (Maldives, Marshall Islands, Tuvalu) are mostly islets: keep them all.
    const total = areas.reduce((sum, v) => sum + v, 0);
    const minArea = total < microStateKm2 ? 0.01 : minIslandKm2;
    const kept = polys
      .filter((poly, i) => areas[i] >= minArea || topN.has(i) || isShared(poly[0]))
      .map((poly) => [poly[0], ...poly.slice(1).filter((hole) => ringAreaKm2(hole) >= minIslandKm2 || isShared(hole))].map(simplifyRing));
    const geometry = kept.length === 1 ? { type: 'Polygon', coordinates: kept[0] } : { type: 'MultiPolygon', coordinates: kept };
    return { ...shape, geometry };
  });

  return { result, before, after, arcs: arcCache.size };
};

const crossing = (p1, p2, p3, p4) => {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};

/** Locations of segment crossings within each shape (rings of one shape must not cross). */
export const findCrossings = (shapes) => {
  const hits = [];
  for (const shape of shapes) {
    const segs = [];
    for (const poly of polysOf(shape.geometry)) for (const ring of poly) for (let i = 1; i < ring.length; i += 1) segs.push([ring[i - 1], ring[i]]);
    const grid = new Map();
    segs.forEach((sg, si) => {
      const x0 = Math.floor(Math.min(sg[0][0], sg[1][0]) / 0.1);
      const x1 = Math.floor(Math.max(sg[0][0], sg[1][0]) / 0.1);
      const y0 = Math.floor(Math.min(sg[0][1], sg[1][1]) / 0.1);
      const y1 = Math.floor(Math.max(sg[0][1], sg[1][1]) / 0.1);
      for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
        const k = x * 100000 + y;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(si);
      }
    });
    const seen = new Set();
    for (const list of grid.values()) {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const k = list[i] * 1e7 + list[j];
          if (seen.has(k)) continue;
          seen.add(k);
          const a = segs[list[i]];
          const b = segs[list[j]];
          if (crossing(a[0], a[1], b[0], b[1])) hits.push(a[0], a[1], b[0], b[1]);
        }
      }
    }
  }
  return hits;
};

export const pointInRing = (x, y, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

// Interior "visual centre" of the largest polygon (grid-search pole of inaccessibility).
// Used as the map target / label anchor so it always falls on land inside the unit.
export const interiorPoint = (geometry) => {
  const polygons = polysOf(geometry);
  const poly = polygons.reduce((best, p) => (ringAreaKm2(p[0]) > ringAreaKm2(best[0]) ? p : best), polygons[0]);
  const outer = poly[0];
  const xs = outer.map((p) => p[0]);
  const ys = outer.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const N = 48;
  let best = null;
  for (let i = 0; i <= N; i += 1) {
    for (let j = 0; j <= N; j += 1) {
      const x = minX + ((maxX - minX) * i) / N;
      const y = minY + ((maxY - minY) * j) / N;
      if (!pointInRing(x, y, outer) || poly.slice(1).some((hole) => pointInRing(x, y, hole))) continue;
      let d = Infinity;
      for (const ring of poly) {
        for (let k = 1; k < ring.length; k += 1) d = Math.min(d, distKm([x, y], ring[k - 1], ring[k]));
      }
      if (!best || d > best.d) best = { x, y, d };
    }
  }
  return best ? { lat: round(best.y), lng: round(best.x) } : null;
};

export const setPrecision = (value) => {
  precision = value;
};

/** Simplify units + context land together, refining wherever the result self-intersects. */
export const simplifyWithRefinement = (units, context, opts, log = console.log, { widen = false, maxPasses = 10 } = {}) => {
  precision = opts.precision ?? 1e4;
  const zones = new Map();
  let pass = simplifyCollection([...units, ...context], opts, zones);
  let stalled = 0;
  let lastHits = Infinity;
  for (let iteration = 1; iteration <= maxPasses; iteration += 1) {
    const hits = findCrossings(pass.result);
    if (hits.length === 0) break;
    // With `widen` (coarse sets), a crossing that survives a pass gets a wider zone next time: at large
    // tolerances the offending segment can be far longer than the 3×3 cells around the crossing.
    stalled = widen && hits.length >= lastHits ? stalled + 1 : 0;
    lastHits = hits.length;
    const reach = 1 << Math.min(stalled, 6);
    for (const p of hits) {
      // mark the cell and its neighbours, so the whole local stretch of the arc is refined
      const [cx, cy] = zoneKey(p).split(',').map(Number);
      for (let dx = -reach; dx <= reach; dx += 1) for (let dy = -reach; dy <= reach; dy += 1) {
        const k = `${cx + dx},${cy + dy}`;
        zones.set(k, (zones.get(k) ?? 0) + 1);
      }
    }
    log(`  pass ${iteration}: ${hits.length / 4} crossings -> refining`);
    pass = simplifyCollection([...units, ...context], opts, zones);
  }
  return { ...pass, remaining: findCrossings(pass.result).length / 4 };
};

const run = (inFile, outFile, listKey, opts) => {
  const src = path.join(DATA_DIR, inFile);
  if (!fs.existsSync(src)) {
    console.warn(`skip: ${inFile} not found`);
    return;
  }
  const bundle = JSON.parse(fs.readFileSync(src, 'utf8'));
  const units = bundle[listKey];
  const context = Array.isArray(bundle.contextLand) ? bundle.contextLand : [];
  // Simplify, then refine wherever the result self-intersects, until it is clean (source data has none).
  const { result, before, after, arcs, remaining } = simplifyWithRefinement(units, context, opts);
  if (remaining) console.warn(`  ${remaining} crossings remain`);
  bundle[listKey] = result.slice(0, units.length).map((unit) => ({
    ...unit,
    labelPoint: unit.labelPoint ?? interiorPoint(unit.geometry) ?? unit.centroid,
  }));
  if (context.length) bundle.contextLand = result.slice(units.length);
  const json = JSON.stringify(bundle);
  fs.writeFileSync(path.join(DATA_DIR, outFile), json);
  console.log(`${outFile}: ${before} -> ${after} points, ${arcs} shared arcs, ${(json.length / 1e6).toFixed(2)} MB`);
};

export const DATA_DIRECTORY = DATA_DIR;
export const WORLD_MIN_OPTS = { epsKm: 2.5, relEps: 0.004, minIslandKm2: 4 };
export const CHINA_MIN_OPTS = { epsKm: 0.8, relEps: 0.004, minIslandKm2: 1, precision: 1e5 };

// Run only when executed directly (build-globe-data.mjs imports the functions above).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run('country-registry.json', 'country-registry.min.json', 'countries', WORLD_MIN_OPTS);
  run('prc-province-registry.json', 'prc-province-registry.min.json', 'divisions', CHINA_MIN_OPTS);
}
