#!/usr/bin/env node
// Fills gaps in public/data/country-registry.json left by build-registry.mjs:
//  1. Countries whose World Bank data was missing at build time but which have manual
//     population/area in scripts/manual-overrides.json become quizzable units.
//  2. Every other Natural Earth feature not in the registry (Western Sahara, Taiwan, Palestine,
//     small territories...) is kept as non-quizzable "context land" so the map has no holes.
//
//   node scripts/patch-missing-countries.mjs [path/to/ne_10m_admin_0_countries.geojson]
//
// Without a path the Natural Earth file is downloaded (GitHub raw).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const REGISTRY = path.join(ROOT, 'public/data/country-registry.json');
const OVERRIDES = path.join(ROOT, 'scripts/manual-overrides.json');
const NE_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson';

// Natural Earth ADM0_A3 codes that differ from the ISO codes used by the registry.
const NE_CODE_TO_ISO3 = { SDS: 'SSD', KOS: 'XKX' };
// Not drawn at all (would stretch the map bounds or are not land territories).
const SKIP = new Set(['ATA']);

const loadNaturalEarth = async () => {
  const file = process.argv[2];
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const response = await fetch(NE_URL);
  if (!response.ok) throw new Error(`Natural Earth download failed: ${response.status}`);
  return response.json();
};

const bboxCentre = (geometry) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (a) => {
    if (typeof a[0] === 'number') {
      minX = Math.min(minX, a[0]);
      maxX = Math.max(maxX, a[0]);
      minY = Math.min(minY, a[1]);
      maxY = Math.max(maxY, a[1]);
    } else a.forEach(walk);
  };
  walk(geometry.coordinates);
  return { lat: (minY + maxY) / 2, lng: (minX + maxX) / 2 };
};

const main = async () => {
  const registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  const overridesFile = JSON.parse(fs.readFileSync(OVERRIDES, 'utf8'));
  const overrides = overridesFile.countryOverrides ?? {};
  const ne = await loadNaturalEarth();
  const have = new Set(registry.countries.map((c) => c.iso3));
  const added = [];
  const context = [];

  for (const feature of ne.features ?? []) {
    const p = feature.properties ?? {};
    const g = feature.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    const neCode = p.ADM0_A3;
    const iso3 = NE_CODE_TO_ISO3[neCode] ?? (p.ISO_A3 && p.ISO_A3 !== '-99' ? p.ISO_A3 : neCode);
    if (have.has(iso3) || have.has(neCode) || SKIP.has(neCode)) continue;

    const manual = overrides[iso3];
    if (manual?.population?.value && manual?.area?.value && manual.capital) {
      const name = manual.name || p.NAME_EN || p.NAME;
      registry.countries.push({
        iso3,
        iso2: p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : undefined,
        name,
        aliases: [...new Set([p.NAME, p.NAME_EN, p.NAME_LONG, p.FORMAL_EN, ...(manual.aliases ?? [])].filter((a) => a && a !== name))],
        continent: manual.continent || p.CONTINENT,
        capital: manual.capital,
        capitalAliases: manual.capitalAliases ?? [],
        centroid: bboxCentre(g),
        population: { value: manual.population.value, year: manual.population.year },
        area: { value: manual.area.value, year: manual.area.year },
        geometry: g,
      });
      have.add(iso3);
      added.push(name);
    } else {
      context.push({ code: neCode, name: p.NAME_EN || p.NAME || neCode, geometry: g });
    }
  }

  // Two Natural Earth features mapped onto one ISO code (e.g. Somaliland -> SOM via manual-overrides)
  // must become one unit, or ids collide. The first (primary) entry keeps its data; geometries merge.
  const byIso = new Map();
  for (const country of registry.countries) {
    const existing = byIso.get(country.iso3);
    if (!existing) {
      byIso.set(country.iso3, country);
      continue;
    }
    // The entry that only exists because of a geometryIsoByName mapping is the secondary one.
    const mappedNames = new Set(Object.keys(overridesFile.geometryIsoByName ?? {}));
    const primary = mappedNames.has(existing.name) ? country : existing;
    const secondary = primary === existing ? country : existing;
    const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    primary.geometry = { type: 'MultiPolygon', coordinates: [...polys(primary.geometry), ...polys(secondary.geometry)] };
    byIso.set(country.iso3, primary);
    console.log(`merged duplicate ${country.iso3}: ${secondary.name} into ${primary.name}`);
  }
  registry.countries = [...byIso.values()];
  registry.countries.sort((a, b) => a.name.localeCompare(b.name));
  registry.contextLand = context;
  fs.writeFileSync(REGISTRY, JSON.stringify(registry));
  console.log(`added quizzable: ${added.join(', ') || 'none'}`);
  console.log(`context land (drawn, not quizzed): ${context.length}`);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
