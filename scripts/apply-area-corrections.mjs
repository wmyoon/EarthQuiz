#!/usr/bin/env node
// Applies the curated area corrections in scripts/manual-overrides.json to the existing full-resolution
// registries, so they can be fixed without re-running the World Bank / NBS builds (which also apply them).
//
//   node scripts/apply-area-corrections.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const overrides = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/manual-overrides.json'), 'utf8'));

const patch = (file, listKey, idKey, areaKey, corrections) => {
  const full = path.join(ROOT, 'public/data', file);
  const bundle = JSON.parse(fs.readFileSync(full, 'utf8'));
  const changed = [];
  for (const unit of bundle[listKey]) {
    const fix = corrections[unit[idKey]];
    if (!fix || typeof fix !== 'object') continue;
    const before = unit[areaKey]?.value;
    if (before === fix.value) continue;
    unit[areaKey] = { ...unit[areaKey], value: fix.value, ...(fix.year ? { year: fix.year } : {}), source: fix.source };
    changed.push(`${unit[idKey]} ${before} -> ${fix.value}`);
  }
  fs.writeFileSync(full, JSON.stringify(bundle));
  console.log(`${file}: ${changed.length} corrected${changed.length ? `\n  ${changed.join('\n  ')}` : ''}`);
};

patch('country-registry.json', 'countries', 'iso3', 'area', overrides.areaCorrections ?? {});
patch('prc-province-registry.json', 'divisions', 'divisionId', 'areaKm2', overrides.prcAreaCorrections ?? {});
