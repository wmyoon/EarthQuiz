#!/usr/bin/env node
// Gives Beijing, Tianjin, Shanghai and Hong Kong accurate outlines for the screens that draw a place on its own (Learn,
// Silhouette, Size Off, the quiz), and Hebei, Jiangsu and Zhejiang ones that fit beside them. The China map, the globe
// and the scoring keep the World Bank shapes. Macau's: scripts/add-macau-outline.mjs.
//
// Outlines: scripts/data/china-outlines-osm.geojson, made by scripts/build-china-outlines.py
// (© OpenStreetMap contributors, ODbL 1.0).
//
//   node scripts/add-china-outlines.mjs
//
// Patches public/data/prc-province-registry.json and .min.json in place; safe to run again.
import fs from 'node:fs';
import path from 'node:path';
import { decodeBundle, encodeBundle } from './encode-registries.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/china-outlines-osm.geojson'), 'utf8'));
const NOTE =
  'Outlines of Beijing, Tianjin, Shanghai and Hong Kong, and the edges of Hebei, Jiangsu and Zhejiang beside them: OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0).';

for (const file of ['prc-province-registry.json', 'prc-province-registry.min.json']) {
  const full = path.join(ROOT, 'public/data', file);
  const registry = JSON.parse(fs.readFileSync(full, 'utf8'));
  const packed = Boolean(registry.topology);
  decodeBundle(registry, 'divisions');
  for (const { properties, geometry } of features) registry.divisions.find((d) => d.divisionId === properties.id).outlineGeometry = geometry;
  registry.source = { ...registry.source, cityOutlines: 'https://www.openstreetmap.org/copyright' };
  if (!registry.dataNote.includes(NOTE)) registry.dataNote = `${registry.dataNote} ${NOTE}`;
  fs.writeFileSync(full, JSON.stringify(packed ? encodeBundle(registry, 'divisions').bundle : registry));
  console.log(`${file}: ${features.length} outlines set.`);
}
