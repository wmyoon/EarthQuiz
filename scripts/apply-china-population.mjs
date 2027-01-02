#!/usr/bin/env node
// Puts the populations in scripts/data/china-population.json into China's data files in place, so they can be
// updated without the World Bank's map (build-prc-registry.mjs reads the same file). Safe to run again.
//
//   node scripts/apply-china-population.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { refDate, sources, people } = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/china-population.json'), 'utf8'));
const sourceOf = (id) => sources[id] ?? sources.mainland;
const allSources = Object.values(sources).join('; ');

const OLD_NOTE = /Mainland population is parsed from NBS Census Communiqué No\.3 \(2020 reference point\)\./;
const NOTE = 'Population is for the end of 2025: the mainland from the China Statistical Yearbook 2026, rounded to the nearest 10,000.';

for (const [file, listKey, idKey] of [
  ['prc-province-registry.json', 'divisions', 'divisionId'],
  ['prc-province-registry.min.json', 'divisions', 'divisionId'],
  ['china-facts.json', 'units', 'id'],
]) {
  const full = path.join(ROOT, 'public/data', file);
  const bundle = JSON.parse(fs.readFileSync(full, 'utf8'));
  const ids = bundle[listKey].map((unit) => unit[idKey]).sort();
  if (ids.join() !== Object.keys(people).sort().join()) throw new Error(`${file}: its places are not the ones in china-population.json`);
  for (const unit of bundle[listKey]) {
    unit.population = { ...unit.population, value: people[unit[idKey]], refDate, source: sourceOf(unit[idKey]) };
  }
  bundle.dataNote = bundle.dataNote.replace(OLD_NOTE, NOTE);
  bundle.source = { ...bundle.source, facts: allSources, population: allSources };
  fs.writeFileSync(full, JSON.stringify(bundle));
  console.log(`${file}: ${ids.length} populations, ${refDate}`);
}
