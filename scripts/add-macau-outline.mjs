#!/usr/bin/env node
// Gives Macau a detailed land outline for the screens that draw it on its own (Learn, Silhouette,
// Bigger or Smaller). The China map keeps the World Bank shape, so shared borders stay identical.
//
// Outline: scripts/data/macau-land-osm.geojson, derived from OpenStreetMap by
// scripts/derive-macau-outline.py (© OpenStreetMap contributors, ODbL 1.0).
//
//   node scripts/add-macau-outline.mjs
//
// Patches public/data/prc-province-registry.json and .min.json in place; safe to run again.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SOURCE = path.join(ROOT, 'scripts/data/macau-land-osm.geojson');
const NOTE = 'Macau outline: land from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0).';

const raw = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
const outline = raw.type === 'FeatureCollection' ? raw.features[0].geometry : raw;

for (const file of ['prc-province-registry.json', 'prc-province-registry.min.json']) {
  const full = path.join(ROOT, 'public/data', file);
  const registry = JSON.parse(fs.readFileSync(full, 'utf8'));
  const macau = registry.divisions.find((d) => d.isoCode === 'CN-MO');
  macau.outlineGeometry = outline;
  registry.source = { ...registry.source, macauOutline: 'https://www.openstreetmap.org/relation/1867188' };
  if (!registry.dataNote.includes(NOTE)) registry.dataNote = `${registry.dataNote} ${NOTE}`;
  fs.writeFileSync(full, JSON.stringify(registry));
  console.log(`${file}: Macau outline set (${outline.coordinates.flat(2).length} points).`);
}
