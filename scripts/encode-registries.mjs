#!/usr/bin/env node
// Stores the browser registries' shapes as shared arcs (the TopoJSON idea, no dependencies), so a border
// between two neighbours is stored once instead of twice.
//
//   node scripts/encode-registries.mjs        (run after simplify-registries.mjs; `npm run build:data:min`)
//
// Rewrites public/data/country-registry.min.json and prc-province-registry.min.json in place:
//   - every point is an integer on a grid of 1/quantization degrees (the smallest power of ten that
//     keeps every coordinate exactly: 1e4 for the world, 1e5 for China, as simplify-registries rounds them);
//   - rings are cut at junctions (points with more than two neighbours) and at every ring's own first
//     point, so each ring decodes with its points in the original order, from the original start;
//   - each arc is stored once, delta-encoded [x0, y0, dx1, dy1, ...]; a ring lists arc references
//     (i = arc i forwards, ~i = arc i reversed), consecutive arcs share their end point;
//   - geometry becomes { type, arcs } with the same nesting as GeoJSON's coordinates, and the bundle gets
//     `topology: { quantization, arcs }`. Every other field is left exactly as it was.
// Decoder: src/lib/registryArcs.ts. The script checks its own output decodes to the input (≤ 1e-9°) before
// writing, and is idempotent: an encoded file is decoded first, so running it twice gives identical bytes.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DATA_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/data');
const QUANTIZATIONS = [1e4, 1e5, 1e6, 1e7];
const TOLERANCE = 1e-9;

const polygonsOf = (geometry) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);

/** Every geometry in a bundle, in file order, with a setter to put the replacement back. */
const geometrySlots = (bundle, listKey) => {
  const slots = [];
  for (const unit of bundle[listKey] ?? []) {
    for (const field of ['geometry', 'outlineGeometry']) {
      if (unit[field]) slots.push({ get: () => unit[field], set: (g) => (unit[field] = g) });
    }
  }
  for (const land of bundle.contextLand ?? []) slots.push({ get: () => land.geometry, set: (g) => (land.geometry = g) });
  return slots;
};

// --- Decode (same algorithm as src/lib/registryArcs.ts) --------------------------------------------

export const decodeBundle = (bundle, listKey) => {
  if (!bundle.topology) return bundle;
  const { quantization: q, arcs: flat } = bundle.topology;
  const arcs = flat.map((a) => {
    const pts = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < a.length; i += 2) {
      x += a[i];
      y += a[i + 1];
      pts.push([x / q, y / q]);
    }
    return pts;
  });
  const ring = (refs) => {
    const out = [];
    refs.forEach((ref, i) => {
      const pts = ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref];
      for (let j = i === 0 ? 0 : 1; j < pts.length; j += 1) out.push(pts[j]);
    });
    return out;
  };
  for (const slot of geometrySlots(bundle, listKey)) {
    const g = slot.get();
    if (!g.arcs) continue;
    slot.set({ type: g.type, coordinates: g.type === 'Polygon' ? g.arcs.map(ring) : g.arcs.map((p) => p.map(ring)) });
  }
  delete bundle.topology;
  return bundle;
};

// --- Encode ----------------------------------------------------------------------------------------

const pickQuantization = (geometries) => {
  for (const q of QUANTIZATIONS) {
    const exact = geometries.every((g) =>
      polygonsOf(g).every((poly) => poly.every((r) => r.every((p) => p.every((v) => Math.abs(Math.round(v * q) / q - v) <= TOLERANCE)))),
    );
    if (exact) return q;
  }
  throw new Error('coordinates need more than 1e7 precision');
};

export const encodeBundle = (bundle, listKey) => {
  const slots = geometrySlots(bundle, listKey);
  const geometries = slots.map((s) => s.get());
  const q = pickQuantization(geometries);
  const keyOf = (p) => `${p[0]},${p[1]}`;
  // Rings as open lists of integer points (the closing point is implied).
  const ringsOf = (g) =>
    polygonsOf(g).map((poly) =>
      poly.map((r) => {
        const first = r[0];
        const last = r[r.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) throw new Error('open ring');
        return r.slice(0, -1).map((p) => [Math.round(p[0] * q), Math.round(p[1] * q)]);
      }),
    );
  const intRings = geometries.map(ringsOf);

  // Cut points: junctions (more than two distinct neighbours) and every ring's start.
  const neighbours = new Map();
  const cuts = new Set();
  for (const polys of intRings) {
    for (const poly of polys) {
      for (const pts of poly) {
        cuts.add(keyOf(pts[0]));
        const keys = pts.map(keyOf);
        keys.forEach((k, i) => {
          if (!neighbours.has(k)) neighbours.set(k, new Set());
          const set = neighbours.get(k);
          set.add(keys[(i + 1) % keys.length]);
          set.add(keys[(i - 1 + keys.length) % keys.length]);
        });
      }
    }
  }
  for (const [k, set] of neighbours) if (set.size > 2) cuts.add(k);

  const arcs = [];
  const arcIndex = new Map();
  const pathKey = (pts) => pts.map(keyOf).join(';');
  const addArc = (pts) => {
    const fwd = pathKey(pts);
    if (arcIndex.has(fwd)) return arcIndex.get(fwd);
    const rev = pathKey([...pts].reverse());
    if (arcIndex.has(rev)) return ~arcIndex.get(rev);
    arcIndex.set(fwd, arcs.length);
    arcs.push(pts);
    return arcs.length - 1;
  };
  const encodeRing = (open) => {
    const pts = [...open, open[0]];
    const refs = [];
    let start = 0;
    for (let i = 1; i < pts.length; i += 1) {
      if (i === pts.length - 1 || cuts.has(keyOf(pts[i]))) {
        refs.push(addArc(pts.slice(start, i + 1)));
        start = i;
      }
    }
    return refs;
  };

  slots.forEach((slot, i) => {
    const g = geometries[i];
    const encoded = intRings[i].map((poly) => poly.map(encodeRing));
    slot.set({ type: g.type, arcs: g.type === 'Polygon' ? encoded[0] : encoded });
  });
  bundle.topology = {
    quantization: q,
    arcs: arcs.map((pts) => {
      const out = [];
      let px = 0;
      let py = 0;
      for (const [x, y] of pts) {
        out.push(x - px, y - py);
        px = x;
        py = y;
      }
      return out;
    }),
  };
  return { bundle, quantization: q, arcCount: arcs.length, points: arcs.reduce((n, a) => n + a.length, 0) };
};

/** Largest coordinate difference between two bundles' shapes (Infinity if the structure differs). */
export const maxShapeError = (a, b, listKey) => {
  const sa = geometrySlots(a, listKey).map((s) => s.get());
  const sb = geometrySlots(b, listKey).map((s) => s.get());
  if (sa.length !== sb.length) return Infinity;
  let max = 0;
  for (let i = 0; i < sa.length; i += 1) {
    if (sa[i].type !== sb[i].type) return Infinity;
    const pa = polygonsOf(sa[i]);
    const pb = polygonsOf(sb[i]);
    if (pa.length !== pb.length) return Infinity;
    for (let j = 0; j < pa.length; j += 1) {
      if (pa[j].length !== pb[j].length) return Infinity;
      for (let k = 0; k < pa[j].length; k += 1) {
        const ra = pa[j][k];
        const rb = pb[j][k];
        if (ra.length !== rb.length) return Infinity;
        for (let m = 0; m < ra.length; m += 1) {
          max = Math.max(max, Math.abs(ra[m][0] - rb[m][0]), Math.abs(ra[m][1] - rb[m][1]));
        }
      }
    }
  }
  return max;
};

const run = (file, listKey) => {
  const target = path.join(DATA_DIR, file);
  if (!fs.existsSync(target)) {
    console.warn(`skip: ${file} not found`);
    return;
  }
  const text = fs.readFileSync(target, 'utf8');
  const plain = decodeBundle(JSON.parse(text), listKey);
  const before = JSON.stringify(plain).length;
  const { bundle, quantization, arcCount, points } = encodeBundle(structuredClone(plain), listKey);
  const json = JSON.stringify(bundle);
  const error = maxShapeError(decodeBundle(JSON.parse(json), listKey), plain, listKey);
  if (!(error <= TOLERANCE)) throw new Error(`${file}: decoded shapes differ by ${error}`);
  fs.writeFileSync(target, json);
  console.log(`${file}: ${arcCount} arcs, ${points} points, 1/${quantization}°, ${(before / 1e6).toFixed(2)} -> ${(json.length / 1e6).toFixed(2)} MB`);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run('country-registry.min.json', 'countries');
  run('prc-province-registry.min.json', 'divisions');
}
