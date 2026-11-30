#!/usr/bin/env node
// Replaces Natural Earth's coarse Monaco polygon (19 km², misplaced over Cap-d'Ail and Beausoleil)
// with the geoBoundaries ADM0 boundary (2.03 km²), and returns the land the coarse polygon wrongly
// took from France to France, so the map has no hole.
//
// Boundary: geoBoundaries gbOpen MCO ADM0, derived from OpenStreetMap (© OpenStreetMap contributors,
// ODbL 1.0) - https://www.geoboundaries.org
//
//   npm i --no-save polygon-clipping   # one-off, not a project dependency
//   node scripts/replace-monaco-boundary.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const REGISTRY = path.join(ROOT, 'public/data/country-registry.json');
const SOURCE = path.join(ROOT, 'scripts/data/monaco-geoboundaries.geojson');

let pc;
try {
  pc = (await import('polygon-clipping')).default;
} catch {
  console.error('polygon-clipping is needed for this one-off step: npm i --no-save polygon-clipping');
  process.exit(1);
}

const registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
const monaco = registry.countries.find((c) => c.iso3 === 'MCO');
const france = registry.countries.find((c) => c.iso3 === 'FRA');
if (monaco.boundarySource === 'geoBoundaries') {
  console.log('Monaco already replaced; nothing to do.');
  process.exit(0);
}

const precise = JSON.parse(fs.readFileSync(SOURCE, 'utf8')).features[0].geometry;
const asMulti = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

// Land the coarse polygon covered outside real Monaco goes back to France.
const leftover = pc.difference(asMulti(monaco.geometry), asMulti(precise));
const franceNew = pc.difference(pc.union(asMulti(france.geometry), leftover), asMulti(precise));
france.geometry = { type: 'MultiPolygon', coordinates: franceNew };
monaco.geometry = precise;
monaco.centroid = { lat: 43.7384, lng: 7.4246 };
monaco.boundarySource = 'geoBoundaries';
registry.boundaryNotes = [
  ...(registry.boundaryNotes ?? []),
  'Monaco: geoBoundaries gbOpen ADM0 (derived from OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0).',
];
fs.writeFileSync(REGISTRY, JSON.stringify(registry));
console.log(`Monaco replaced (${precise.coordinates[0].length} points); France now ${franceNew.length} polygons.`);
