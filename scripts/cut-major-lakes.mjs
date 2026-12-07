#!/usr/bin/env node
// Cuts the world's major lakes out of the country shapes (WM, 7 Dec 2026: "Check the land borders of
// Uganda because it includes Lake Victoria").
//
// Natural Earth's admin-0 countries fill lakes in as land: Lake Victoria was split between Uganda,
// Tanzania and Kenya, and the Great Lakes, Tanganyika, Malawi and Baikal were land too. So outlines
// had a lake's worth of false land, and borders through lakes counted as land borders. Atlases show the
// big lakes as water; so do we now.
//
// "Major" is a plain rule, so it can be checked: natural lakes (Natural Earth class Lake or Alkaline
// Lake) of at least MIN_KM2, not reservoirs, and not Australia's salt pans, which are dry most years.
// The list is written to scripts/data/major-lakes-ne10m.geojson (Natural Earth 10m lakes, public
// domain), so the rebuild needs only that file.
//
//   curl -L -o scripts/data/ne_10m_lakes.geojson \
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson
//   npm i --no-save polygon-clipping   # one-off, not a project dependency (or set POLYGON_CLIPPING to its path)
//   node scripts/cut-major-lakes.mjs
//   npm run build:data:min && npm run build:data:globe
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const REGISTRY = path.join(ROOT, 'public/data/country-registry.json');
const ALL_LAKES = path.join(ROOT, 'scripts/data/ne_10m_lakes.geojson');
const MAJOR_LAKES = path.join(ROOT, 'scripts/data/major-lakes-ne10m.geojson');
const MIN_KM2 = 5_000;
/** Usually-dry salt pans (Natural Earth draws their flood extent): not water on an atlas page. */
const SALT_PANS = new Set(['Lake Eyre North', 'Lake Torrens', 'Lake Gairdner', 'Lake Eyre South', 'Lake Frome', 'Lake Mackay', 'Lake Amadeus']);

let pc;
try {
  pc = (await import(process.env.POLYGON_CLIPPING ? pathToFileURL(process.env.POLYGON_CLIPPING).href : 'polygon-clipping')).default;
} catch {
  console.error('polygon-clipping is needed for this one-off step: npm i --no-save polygon-clipping');
  process.exit(1);
}

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
/** Area of a ring on the sphere, km² (the usual spherical-excess sum). */
const ringKm2 = (ring) => {
  let a = 0;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    a += rad(ring[i + 1][0] - ring[i][0]) * (2 + Math.sin(rad(ring[i][1])) + Math.sin(rad(ring[i + 1][1])));
  }
  return Math.abs((a * R * R) / 2);
};
const polygonsOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const areaKm2 = (g) => polygonsOf(g).reduce((sum, p) => sum + ringKm2(p[0]) - p.slice(1).reduce((s, h) => s + ringKm2(h), 0), 0);

if (!fs.existsSync(MAJOR_LAKES)) {
  if (!fs.existsSync(ALL_LAKES)) {
    console.error(`Download Natural Earth 10m lakes to ${ALL_LAKES} first (see the header).`);
    process.exit(1);
  }
  const all = JSON.parse(fs.readFileSync(ALL_LAKES, 'utf8'));
  const chosen = all.features
    .filter((f) => ['Lake', 'Alkaline Lake'].includes(f.properties.featurecla) && !SALT_PANS.has(f.properties.name))
    .map((f) => ({ f, km2: areaKm2(f.geometry) }))
    .filter(({ km2 }) => km2 >= MIN_KM2)
    .sort((a, b) => b.km2 - a.km2)
    .map(({ f, km2 }) => ({ type: 'Feature', properties: { name: f.properties.name, areaKm2: Math.round(km2) }, geometry: f.geometry }));
  fs.writeFileSync(
    MAJOR_LAKES,
    JSON.stringify({
      type: 'FeatureCollection',
      source: 'Natural Earth 10m lakes (public domain), https://www.naturalearthdata.com',
      rule: `Natural lakes of at least ${MIN_KM2} km² (classes Lake and Alkaline Lake; no reservoirs, no Australian salt pans)`,
      features: chosen,
    }),
  );
  console.log(`Chose ${chosen.length} lakes: ${chosen.map((c) => c.properties.name).join(', ')}`);
}

const lakes = JSON.parse(fs.readFileSync(MAJOR_LAKES, 'utf8')).features;
const registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
if (registry.lakesCut) {
  console.log('Lakes already cut; nothing to do.');
  process.exit(0);
}

const boxOf = (g) => {
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const p of polygonsOf(g)) for (const [x, y] of p[0]) [w, s, e, n] = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
  return [w, s, e, n];
};
const overlaps = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
// Six decimals, as the registry stores them: a border point where it meets a lake shore is computed the
// same way for both neighbours, so their shared borders stay identical vertex for vertex.
const round6 = (n) => Math.round(n * 1e6) / 1e6;
const clean = (multi) =>
  multi
    .map((polygon) =>
      polygon
        .map((ring) => ring.map(([x, y]) => [round6(x), round6(y)]).filter((p, i, r) => i === 0 || p[0] !== r[i - 1][0] || p[1] !== r[i - 1][1]))
        .filter((ring) => ring.length >= 4),
    )
    .filter((polygon) => polygon.length && polygon[0].length >= 4);

/**
 * polygon-clipping drops vertices that lie on a straight line (long straight borders: the 49th
 * parallel, Kenya–Somalia). Each neighbour keeps its own copy of a shared border, and borders are
 * matched vertex for vertex, so put back every original vertex that lies on an output edge.
 */
const CELL = 0.05;
const restoreStraightRuns = (multi, original) => {
  const grid = new Map();
  for (const polygon of polygonsOf(original))
    for (const ring of polygon)
      for (const v of ring) {
        const key = `${Math.floor(v[0] / CELL)},${Math.floor(v[1] / CELL)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(v);
      }
  const between = (a, b) => {
    const found = new Map();
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return [];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i += 1)
      for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j += 1)
        for (const v of grid.get(`${i},${j}`) ?? []) {
          const t = ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / len2;
          if (t <= 1e-12 || t >= 1 - 1e-12) continue;
          const off = Math.abs((v[0] - a[0]) * dy - (v[1] - a[1]) * dx) / Math.sqrt(len2);
          if (off <= 2e-7) found.set(`${v[0]},${v[1]}`, { v, t });
        }
    return [...found.values()].sort((p, q) => p.t - q.t).map(({ v }) => v);
  };
  return multi.map((polygon) =>
    polygon.map((ring) => {
      const out = [];
      for (let i = 0; i + 1 < ring.length; i += 1) out.push(ring[i], ...between(ring[i], ring[i + 1]));
      out.push(ring[ring.length - 1]);
      return out;
    }),
  );
};

const lakeBoxes = lakes.map((l) => ({ name: l.properties.name, geometry: l.geometry, box: boxOf(l.geometry) }));
const report = [];
for (const country of registry.countries) {
  if (!country.geometry) continue;
  const box = boxOf(country.geometry);
  const near = lakeBoxes.filter((l) => overlaps(box, l.box));
  if (!near.length) continue;
  const before = areaKm2(country.geometry);
  const cut = restoreStraightRuns(clean(pc.difference(polygonsOf(country.geometry), ...near.map((l) => polygonsOf(l.geometry)))), country.geometry);
  const geometry = cut.length === 1 ? { type: 'Polygon', coordinates: cut[0] } : { type: 'MultiPolygon', coordinates: cut };
  const lost = before - areaKm2(geometry);
  if (lost < 1) continue;
  country.geometry = geometry;
  report.push(`${country.iso3} −${Math.round(lost).toLocaleString('en')} km²`);
}
registry.lakesCut = { rule: `Natural lakes of at least ${MIN_KM2} km²`, source: 'Natural Earth 10m lakes', lakes: lakes.map((l) => l.properties.name) };
registry.dataNote = `${registry.dataNote} Major lakes (natural lakes of at least ${MIN_KM2.toLocaleString('en')} km², Natural Earth 10m lakes) are cut out of the shapes as water.`;
fs.writeFileSync(REGISTRY, JSON.stringify(registry));
console.log(`Cut lakes from ${report.length} countries: ${report.join(', ')}`);
