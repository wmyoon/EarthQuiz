#!/usr/bin/env node
// Builds the lightweight data the first screen needs, plus the border graph:
//
//   public/data/world-globe.json, china-globe.json   coarse shapes as shared, quantised, delta-encoded arcs
//   public/data/world-graph.json, china-graph.json   land adjacency (+ manual bridge/tunnel edges)
//   public/data/world-facts.json, china-facts.json   names, capitals, figures, neighbours (no geometry); each
//                                                    capital's point from scripts/data/capital-points.json
//
// The globe set uses the same topology-preserving simplifier as the .min files (shared borders are one
// arc, simplified once; self-intersections refined away), only with a coarser tolerance. Adjacency is
// computed from the full-resolution build output (falling back to .min), where a shared border is a run
// of identical vertices in two shapes.
//
//   node scripts/build-globe-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import {
  CHINA_MIN_OPTS,
  DATA_DIRECTORY,
  findCrossings,
  interiorPoint,
  pointInRing,
  keyOf,
  openRing,
  polysOf,
  simplifyWithRefinement,
  WORLD_MIN_OPTS,
} from './simplify-registries.mjs';

const GLOBE_VERSION = 1;
const rad = (d) => (d * Math.PI) / 180;
const haversineKm = (a, b) => {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};

// Coarse tolerances for the globe set: ~25k points World. Small shapes keep proportionally finer detail.
// Islands under 750 km² (was 600) are left off the World globe, to pay for the lake shores within the
// size budget (cut-major-lakes.mjs, 7 Dec 2026); the flat map and outlines keep them.
const WORLD_GLOBE_OPTS = { epsKm: 18, relEps: 0.02, minIslandKm2: 750, keepTop: 6, microStateKm2: 2_000, precision: 1e4 };
const CHINA_GLOBE_OPTS = { epsKm: 6, relEps: 0.015, minIslandKm2: 60, keepTop: 6, microStateKm2: 2_000, precision: 1e4 };

/**
 * Manual crossings, as in Travle: fixed links that let you travel overland between shapes that share
 * no land border. Only bridges and tunnels (no ferries), and none touching a disputed territory. Also
 * the rare real land border too short for the shapes to share a vertex (kind 'land', no borderKm).
 */
const MANUAL_EDGES = {
  world: [
    { a: 'DNK', b: 'SWE', kind: 'bridge', via: 'Øresund Bridge', source: 'https://en.wikipedia.org/wiki/%C3%98resund_Bridge' },
    { a: 'FRA', b: 'GBR', kind: 'tunnel', via: 'Channel Tunnel', source: 'https://en.wikipedia.org/wiki/Channel_Tunnel' },
    { a: 'BHR', b: 'SAU', kind: 'bridge', via: 'King Fahd Causeway', source: 'https://en.wikipedia.org/wiki/King_Fahd_Causeway' },
    { a: 'MYS', b: 'SGP', kind: 'bridge', via: 'Johor–Singapore Causeway', source: 'https://en.wikipedia.org/wiki/Johor%E2%80%93Singapore_Causeway' },
    // A real land border the map shapes don't draw: Botswana and Zambia meet for about 150 m on the
    // Zambezi at Kazungula, too short for the outlines to share a vertex (WM, 6 Dec 2026, Gate 3 R1-12).
    { a: 'BWA', b: 'ZMB', kind: 'land', source: 'https://en.wikipedia.org/wiki/Kazungula' },
  ],
  china: [
    { a: 'CN-HK', b: 'CN-MO', kind: 'bridge', via: 'Hong Kong–Zhuhai–Macau Bridge', source: 'https://en.wikipedia.org/wiki/Hong_Kong%E2%80%93Zhuhai%E2%80%93Macau_Bridge' },
  ],
};

/**
 * Landlocked by convention although they border the Caspian Sea, which the data draws as open water.
 * Source: CIA World Factbook, "Field Listing: Coastline" (Caspian coast listed as landlocked).
 */
const CASPIAN_LANDLOCKED = ['AZE', 'KAZ', 'TKM'];
// Where each capital is (scripts/build-capital-points.ts): [lat, lng] by place id.
const CAPITAL_POINTS = JSON.parse(fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'data/capital-points.json'), 'utf8')).points;
const capitalPointOf = (id) => {
  const point = CAPITAL_POINTS[id];
  if (!point) throw new Error(`No capital point for ${id}: run npx tsx scripts/build-capital-points.ts`);
  return { lat: point[0], lng: point[1] };
};
const FACTBOOK_COASTLINE = 'https://www.cia.gov/the-world-factbook/field/coastline/';

// --- Topology: rings -> shared arcs ---------------------------------------------------------------

/** Splits every ring at junctions into arcs; identical arcs (either direction) are stored once. */
const buildTopology = (shapes, quant) => {
  const owners = new Map();
  const nbrs = new Map();
  for (const [si, shape] of shapes.entries()) {
    for (const poly of polysOf(shape.geometry)) {
      for (const ring of poly) {
        const pts = openRing(ring);
        const keys = pts.map(keyOf);
        keys.forEach((k, i) => {
          if (!owners.has(k)) owners.set(k, new Set());
          owners.get(k).add(si);
          if (!nbrs.has(k)) nbrs.set(k, new Set());
          nbrs.get(k).add(keys[(i + 1) % keys.length]);
          nbrs.get(k).add(keys[(i - 1 + keys.length) % keys.length]);
        });
      }
    }
  }
  const isJunction = (k) => nbrs.get(k).size > 2;

  const arcs = [];
  const arcIndex = new Map();
  const toInt = (p) => [Math.round(p[0] * quant), Math.round(p[1] * quant)];
  const pathKey = (pts) => pts.map(keyOf).join(';');

  /** Returns an arc reference: i for forward, ~i (−i−1) for reversed. */
  const addArc = (pts) => {
    const fwd = pathKey(pts);
    if (arcIndex.has(fwd)) return arcIndex.get(fwd);
    const rev = pathKey([...pts].reverse());
    if (arcIndex.has(rev)) return ~arcIndex.get(rev);
    const i = arcs.length;
    arcs.push(pts);
    arcIndex.set(fwd, i);
    return i;
  };

  const encodeRing = (ring) => {
    const pts = openRing(ring);
    const j = pts.findIndex((p) => isJunction(keyOf(p)));
    if (j === -1) {
      // Junction-free ring (island, or a ring identical in two shapes such as an enclave): canonical
      // start at the smallest key, so both owners produce the same arc (one of them reversed).
      let start = 0;
      pts.forEach((p, i) => {
        if (keyOf(p) < keyOf(pts[start])) start = i;
      });
      const rotated = [...pts.slice(start), ...pts.slice(0, start)];
      const forward = [...rotated, rotated[0]];
      const backward = [rotated[0], ...rotated.slice(1).reverse(), rotated[0]];
      const fk = pathKey(forward);
      const bk = pathKey(backward);
      if (arcIndex.has(fk)) return [arcIndex.get(fk)];
      if (arcIndex.has(bk)) return [~arcIndex.get(bk)];
      return [addArc(forward)];
    }
    const rotated = [...pts.slice(j), ...pts.slice(0, j), pts[j]];
    const refs = [];
    let arcStart = 0;
    for (let i = 1; i < rotated.length; i += 1) {
      if (i === rotated.length - 1 || isJunction(keyOf(rotated[i]))) {
        refs.push(addArc(rotated.slice(arcStart, i + 1)));
        arcStart = i;
      }
    }
    return refs;
  };

  const encoded = shapes.map((shape) => polysOf(shape.geometry).map((poly) => poly.map(encodeRing)));
  // Delta-encode each arc in integer units: [x0, y0, dx1, dy1, ...].
  const flatArcs = arcs.map((pts) => {
    const out = [];
    let px = 0;
    let py = 0;
    pts.forEach((p, i) => {
      const [x, y] = toInt(p);
      out.push(i === 0 ? x : x - px, i === 0 ? y : y - py);
      px = x;
      py = y;
    });
    return out;
  });
  return { arcs: flatArcs, shapes: encoded, pointCount: arcs.reduce((n, a) => n + a.length, 0) };
};

/** Same decoder as src/data/globe.ts, for the audit. */
const decodeShape = (polygons, arcs, quant) => {
  const decodeArc = (ref) => {
    const flat = arcs[ref < 0 ? ~ref : ref];
    const pts = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x = i === 0 ? flat[0] : x + flat[i];
      y = i === 0 ? flat[1] : y + flat[i + 1];
      pts.push([x / quant, y / quant]);
    }
    return ref < 0 ? pts.reverse() : pts;
  };
  const coordinates = polygons.map((rings) =>
    rings.map((refs) => {
      const ring = [];
      refs.forEach((ref, i) => ring.push(...(i === 0 ? decodeArc(ref) : decodeArc(ref).slice(1))));
      return ring;
    }),
  );
  return coordinates.length === 1 ? { type: 'Polygon', coordinates: coordinates[0] } : { type: 'MultiPolygon', coordinates };
};

// --- Adjacency ------------------------------------------------------------------------------------

/**
 * Lake shores (the major lakes cut out of the World shapes by cut-major-lakes.mjs) are edges no other
 * shape shares, like a coast, but they aren't coast: Uganda and Malawi stay landlocked.
 */
const LAKES_FILE = { world: 'scripts/data/major-lakes-ne10m.geojson', china: null };
const lakeShoreKeys = (scope) => {
  const keys = new Set();
  const file = LAKES_FILE[scope];
  if (!file || !fs.existsSync(path.join(path.dirname(DATA_DIRECTORY), '..', file))) return keys;
  for (const lake of JSON.parse(fs.readFileSync(path.join(path.dirname(DATA_DIRECTORY), '..', file), 'utf8')).features)
    for (const poly of polysOf(lake.geometry)) for (const ring of poly) for (const v of ring) keys.add(keyOf([Math.round(v[0] * 1e6) / 1e6, Math.round(v[1] * 1e6) / 1e6]));
  return keys;
};

/** Units are neighbours when they share at least one edge (two consecutive identical vertices). */
const buildAdjacency = (shapes, lakeKeys = new Set()) => {
  const edgeOwners = new Map();
  shapes.forEach((shape, si) => {
    for (const poly of polysOf(shape.geometry)) {
      for (const ring of poly) {
        for (let i = 1; i < ring.length; i += 1) {
          const a = keyOf(ring[i - 1]);
          const b = keyOf(ring[i]);
          if (a === b) continue;
          const key = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (!edgeOwners.has(key)) edgeOwners.set(key, { owners: new Set(), km: haversineKm(ring[i - 1], ring[i]), lake: lakeKeys.has(a) || lakeKeys.has(b) });
          edgeOwners.get(key).owners.add(si);
        }
      }
    }
  });
  const pairs = new Map();
  const coastKm = new Array(shapes.length).fill(0);
  for (const { owners, km, lake } of edgeOwners.values()) {
    const list = [...owners];
    if (list.length === 1) {
      if (!lake) coastKm[list[0]] += km;
      continue;
    }
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const [a, b] = list[i] < list[j] ? [list[i], list[j]] : [list[j], list[i]];
        const key = `${a}|${b}`;
        pairs.set(key, (pairs.get(key) ?? 0) + km);
      }
    }
  }
  return { pairs, coastKm };
};

// --- Build ----------------------------------------------------------------------------------------

const readBundle = (base) => {
  const full = path.join(DATA_DIRECTORY, `${base}.json`);
  const min = path.join(DATA_DIRECTORY, `${base}.min.json`);
  const file = fs.existsSync(full) ? full : min;
  return { bundle: JSON.parse(fs.readFileSync(file, 'utf8')), file: path.basename(file) };
};

const round = (n, p = 1e4) => Math.round(n * p) / p;

// Land drawn on the globe only (not in the registry, so not on the flat map or in the border graph):
// Antarctica (WM, 7 Dec 2026). The flat map leaves it out because it would stretch the map's bounds.
// Only its islands over 10,000 km² are kept (Alexander, Berkner, Thurston...): the globe's size budget.
const GLOBE_ONLY_LAND = { world: [{ name: 'Antarctica', file: 'scripts/data/antarctica-ne10m.geojson', minKm2: 10_000 }], china: [] };
const sphericalRingKm2 = (ring) => {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    a += rad(x2 - x1) * (2 + Math.sin(rad(y1)) + Math.sin(rad(y2)));
  }
  return Math.abs((a * 6371 * 6371) / 2);
};
const globeOnlyLand = (scope) =>
  GLOBE_ONLY_LAND[scope].map(({ name, file, minKm2 }) => {
    const geometry = JSON.parse(fs.readFileSync(path.join(path.dirname(DATA_DIRECTORY), '..', file), 'utf8')).features[0].geometry;
    return { name, geometry: { type: 'MultiPolygon', coordinates: geometry.coordinates.filter((p) => sphericalRingKm2(p[0]) >= minKm2) } };
  });

const build = (scope) => {
  const isWorld = scope === 'world';
  const { bundle, file } = readBundle(isWorld ? 'country-registry' : 'prc-province-registry');
  const minBundle = JSON.parse(
    fs.readFileSync(path.join(DATA_DIRECTORY, `${isWorld ? 'country-registry' : 'prc-province-registry'}.min.json`), 'utf8'),
  );
  const listKey = isWorld ? 'countries' : 'divisions';
  const idOf = (u) => (isWorld ? u.iso3 : u.divisionId);
  const units = bundle[listKey];
  const context = Array.isArray(bundle.contextLand) ? bundle.contextLand : [];
  const globeContext = [...context, ...globeOnlyLand(scope)];
  // From the source data, not the clock: rebuilding unchanged data gives byte-identical files.
  const generatedAt = minBundle.generatedAt ?? bundle.generatedAt ?? 'unknown';

  // 1. Globe set.
  const opts = isWorld ? WORLD_GLOBE_OPTS : CHINA_GLOBE_OPTS;
  const quant = opts.precision;
  const simplified = simplifyWithRefinement(units, globeContext, opts, (line) => console.log(`  ${scope}${line}`), { widen: true, maxPasses: 20 });
  if (simplified.remaining) throw new Error(`${scope}: ${simplified.remaining} self-intersections remain in the globe set`);
  const topo = buildTopology(simplified.result, quant);
  const globe = {
    scope,
    version: GLOBE_VERSION,
    generatedAt,
    note: 'Coarse display shapes for the 3D globe and first paint. Not for scoring: answers use the detailed registry.',
    quantization: quant,
    arcs: topo.arcs,
    units: units.map((u, i) => ({ id: idOf(u), polygons: topo.shapes[i] })),
    contextLand: globeContext.map((c, i) => ({ name: c.name, polygons: topo.shapes[units.length + i] })),
  };

  // Audit the decoded globe set: closed rings, no self-intersections, shared borders identical.
  const decoded = [...globe.units, ...globe.contextLand].map((s) => ({ geometry: decodeShape(s.polygons, globe.arcs, quant) }));
  for (const shape of decoded) {
    for (const poly of polysOf(shape.geometry)) {
      for (const ring of poly) {
        if (ring.length < 4 || keyOf(ring[0]) !== keyOf(ring[ring.length - 1])) throw new Error(`${scope}: open or degenerate ring`);
      }
    }
  }
  const crossings = findCrossings(decoded).length / 4;
  if (crossings) throw new Error(`${scope}: ${crossings} self-intersections after quantisation`);

  // 2. Graph, from the detailed geometry.
  const allShapes = [...units, ...context];
  const { pairs, coastKm } = buildAdjacency(allShapes, lakeShoreKeys(scope));
  const nodeId = (i) => (i < units.length ? idOf(units[i]) : `ctx:${context[i - units.length].name}`);
  const edges = [...pairs.entries()]
    .map(([key, km]) => {
      const [a, b] = key.split('|').map(Number);
      return { a: nodeId(a), b: nodeId(b), kind: 'land', borderKm: Math.round(km) };
    })
    .sort((x, y) => (x.a + x.b < y.a + y.b ? -1 : 1));
  const ids = new Set(units.map(idOf));
  for (const manual of MANUAL_EDGES[scope]) {
    if (!ids.has(manual.a) || !ids.has(manual.b)) throw new Error(`${scope}: manual edge ${manual.a}-${manual.b} names an unknown unit`);
    if (edges.some((e) => (e.a === manual.a && e.b === manual.b) || (e.a === manual.b && e.b === manual.a))) {
      throw new Error(`${scope}: manual edge ${manual.a}-${manual.b} duplicates a land border`);
    }
    edges.push(manual);
  }
  const graph = {
    scope,
    version: GLOBE_VERSION,
    generatedAt,
    source: `Shared borders in ${file} (identical vertices in two shapes); manual bridge and tunnel edges as listed.`,
    note:
      'Context land (disputed or non-quizzable territory) appears as ctx: nodes so routes are not falsely blocked; it is never asked about or assigned to a side.',
    nodes: [
      ...units.map((u) => ({ id: idOf(u), kind: 'unit' })),
      ...context.map((c) => ({ id: `ctx:${c.name}`, kind: 'context' })),
    ],
    edges,
  };

  // 3. Facts (no geometry). Figures and names come from the .min bundle the app already trusts.
  const neighboursOf = (id) =>
    edges
      .filter((e) => e.a === id || e.b === id)
      .map((e) => ({ id: e.a === id ? e.b : e.a, kind: e.kind, ...(e.borderKm ? { borderKm: e.borderKm } : {}), ...(e.via ? { via: e.via } : {}), ...(e.kind === 'land' && e.source ? { source: e.source } : {}) }))
      .sort((x, y) => (y.borderKm ?? 0) - (x.borderKm ?? 0));
  const minById = new Map(minBundle[listKey].map((u) => [idOf(u), u]));
  /** The source label point if it lies inside the shape, else the interior "visual centre" (Gansu). */
  const insideLabel = (unit, point) => {
    const inside = point && polysOf(unit.geometry).some((poly) => pointInRing(point.lng, point.lat, poly[0]) && !poly.slice(1).some((h) => pointInRing(point.lng, point.lat, h)));
    return inside ? point : interiorPoint(unit.geometry) ?? point;
  };
  const facts = {
    scope,
    version: GLOBE_VERSION,
    generatedAt,
    source: minBundle.source ?? {},
    dataNote: minBundle.dataNote,
    units: units.map((u, i) => {
      const m = minById.get(idOf(u)) ?? u;
      const id = idOf(u);
      const neighbours = neighboursOf(id);
      const landNeighbours = neighbours.filter((n) => n.kind === 'land');
      const entry = isWorld
        ? {
            id,
            name: m.name,
            aliases: m.aliases ?? [],
            region: m.continent ?? 'Unknown',
            capital: m.capital,
            capitalAliases: m.capitalAliases ?? [],
            capitalPoint: capitalPointOf(id),
            population: m.population,
            area: m.area,
            centroid: { lat: round(m.centroid.lat), lng: round(m.centroid.lng) },
            labelPoint: (() => { const p = insideLabel(u, m.labelPoint ?? m.centroid); return { lat: round(p.lat), lng: round(p.lng) }; })(),
          }
        : {
            id,
            code: m.isoCode,
            name: m.nameEn,
            nameLocal: m.nameZh,
            type: m.type,
            region: m.regionHint,
            aliases: m.aliases ?? [],
            capital: m.capitalPrimary,
            capitalAliases: m.capitalAliases ?? [],
            capitalPoint: capitalPointOf(id),
            population: m.population,
            area: m.areaKm2,
            centroid: { lat: round(m.centroid.lat), lng: round(m.centroid.lng) },
            labelPoint: (() => { const p = insideLabel(u, m.labelPoint ?? m.centroid); return { lat: round(p.lat), lng: round(p.lng) }; })(),
          };
      entry.neighbours = neighbours;
      if (isWorld) {
        // Coastline = edges shared with no other shape. The Caspian states are landlocked by convention.
        const caspian = CASPIAN_LANDLOCKED.includes(id);
        entry.landlocked = caspian || coastKm[i] < 1;
        entry.landlockedSource = caspian ? FACTBOOK_COASTLINE : `Computed: no outline edge in ${file} is open sea`;
        // Entirely surrounded by one country (Lesotho, San Marino).
        entry.enclaveOf = entry.landlocked && landNeighbours.length === 1 ? landNeighbours[0].id : undefined;
      }
      return entry;
    }),
  };

  for (const [name, data] of [
    [`${scope}-globe.json`, globe],
    [`${scope}-graph.json`, graph],
    [`${scope}-facts.json`, facts],
  ]) {
    fs.writeFileSync(path.join(DATA_DIRECTORY, name), JSON.stringify(data));
  }
  const size = (name) => (fs.statSync(path.join(DATA_DIRECTORY, name)).size / 1e3).toFixed(0);
  console.log(
    `${scope}: globe ${topo.pointCount} points in ${topo.arcs.length} arcs (${size(`${scope}-globe.json`)} kB), ` +
      `graph ${edges.length} edges, facts ${size(`${scope}-facts.json`)} kB; audit clean (0 crossings, all rings closed)`,
  );
  return { facts, graph };
};

const world = build('world');
build('china');

// Report for the PR: landlocked countries as computed, so they can be checked against a reference list.
const landlocked = world.facts.units.filter((u) => u.landlocked).map((u) => u.id).sort();
console.log(`world landlocked (${landlocked.length}): ${landlocked.join(' ')}`);
const isolated = world.facts.units.filter((u) => u.neighbours.length === 0).map((u) => u.id).sort();
console.log(`world units with no land or bridge neighbour (${isolated.length}): ${isolated.join(' ')}`);
