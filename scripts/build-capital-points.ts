// Where each place's capital is, for games that measure between capitals (Capital Flight). One point per place: the
// capital the game shows (capitalPrimary), not a second capital.
//
// Source: Natural Earth 10m populated places (public domain), matched by country code and name. The few capitals it
// lacks or names differently are settled in FIXES below. Wikidata points are CC0.
//
//   npx tsx scripts/build-capital-points.ts
//
// Reads  public/data/country-registry.json, public/data/prc-province-registry.json, Natural Earth (downloaded)
// Writes scripts/data/capital-points.json, which build-globe-data.mjs copies into the facts files. Run it again only
// when a capital changes; then run `npm run build:data:globe`.
import fs from 'node:fs';
import path from 'node:path';
import { worldNames } from '../src/lib/registry.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PLACES_URL =
  process.env.NE_PLACES_URL ||
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson';
const OUTPUT = path.join(ROOT, 'scripts/data/capital-points.json');

type Place = {
  name: string;
  nameascii?: string;
  namealt?: string | null;
  namepar?: string | null;
  ls_name?: string | null;
  featurecla: string;
  adm0_a3: string;
  sov_a3: string;
  iso_a2: string;
  latitude: number;
  longitude: number;
  pop_max: number;
};

/** Settled by hand: the name Natural Earth gives (with its country code), or a point from elsewhere. */
const FIXES: Record<string, { ne: string; code: string } | { lat: number; lng: number; source: string }> = {
  AND: { ne: 'Andorra', code: 'AND' }, // Andorra la Vella
  XKX: { ne: 'Pristina', code: 'KOS' },
  MNP: { ne: 'Capitol Hill', code: 'MNP' }, // the seat of government, on Saipan
  PLW: { ne: 'Melekeok', code: 'PLW' }, // Ngerulmud is in Melekeok state, under 2 km away; Koror was the capital before 2006
  GNQ: { lat: 1.5917, lng: 10.8222, source: 'Wikidata Q1140136' }, // Ciudad de la Paz, the capital since 2026; Malabo before
  NRU: { lat: -0.5477, lng: 166.9209, source: 'Wikidata Q31026' }, // Yaren District
  VGB: { lat: 18.4333, lng: -64.6167, source: 'Wikidata Q179431' }, // Road Town
  MAF: { lat: 18.0667, lng: -63.0847, source: 'Wikidata Q200605' }, // Marigot
  SXM: { lat: 18.0242, lng: -63.0433, source: 'Wikidata Q30958' }, // Philipsburg
  VIR: { lat: 18.35, lng: -64.95, source: 'Wikidata Q51681' }, // Charlotte Amalie
};

/** Found by another of their names, and checked: the same city under another spelling. */
const OTHER_NAMES_CHECKED: string[] = [];

/** China's places that Natural Earth files under a code of their own. */
const CHINA_CODES: Record<string, string[]> = { 'CN-HK': ['HKG', 'HK'], 'CN-MO': ['MAC', 'MO'], 'CN-TW': ['TWN', 'TW'] };

/** A capital outranks other places of the same name. */
const RANK = ['Admin-0 capital', 'Admin-0 capital alt', 'Admin-1 capital', 'Admin-0 region capital', 'Admin-1 region capital'];
const rankOf = (place: Place): number => (RANK.indexOf(place.featurecla) + 1) || RANK.length + 1;

const fold = (text: string): string =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const namesOf = (place: Place): string[] =>
  [place.name, place.nameascii, place.namealt, place.namepar, place.ls_name].filter((name): name is string => Boolean(name));
const round = (n: number): number => Math.round(n * 1e4) / 1e4;

const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

const main = async (): Promise<void> => {
  const response = await fetch(PLACES_URL);
  if (!response.ok) throw new Error(`Natural Earth: ${response.status} ${response.statusText}`);
  const places: Place[] = ((await response.json()) as { features: Array<{ properties: Place }> }).features.map((f) => f.properties);

  /** The capital's own name first: another name the game accepts may be a second capital (Cape Town for Pretoria). */
  const find = (codes: string[], names: string[]): { place: Place; name: string } | undefined => {
    const local = places.filter((p) => codes.includes(p.adm0_a3) || codes.includes(p.sov_a3) || codes.includes(p.iso_a2));
    for (const name of names) {
      const place = local
        .filter((p) => namesOf(p).some((other) => fold(other) === fold(name)))
        .sort((a, b) => rankOf(a) - rankOf(b) || b.pop_max - a.pop_max)[0];
      if (place) return { place, name };
    }
    return undefined;
  };

  const points: Record<string, [number, number]> = {};
  const fromElsewhere: string[] = [];
  const missing: string[] = [];
  /** Found only by another of its names: an old capital, a second one, or another spelling. Each is checked by hand. */
  const byOtherName: string[] = [];
  const place = (id: string, codes: string[], names: string[]): void => {
    const fix = FIXES[id];
    if (fix && 'lat' in fix) {
      points[id] = [round(fix.lat), round(fix.lng)];
      fromElsewhere.push(`${id} (${fix.source})`);
      return;
    }
    const hit = fix ? find([fix.code], [fix.ne]) : find(codes, names);
    if (!hit) {
      missing.push(`${id} ${names[0]}`);
      return;
    }
    points[id] = [round(hit.place.latitude), round(hit.place.longitude)];
    if (!fix && hit.name !== names[0]) byOtherName.push(`${id}: ${names[0]} found as ${hit.name}`);
  };

  for (const country of readJson('public/data/country-registry.json').countries) {
    const { capitalPrimary, capitalAliases } = worldNames(country);
    place(country.iso3, [country.iso3, country.iso2].filter(Boolean), [capitalPrimary, ...capitalAliases]);
  }
  for (const division of readJson('public/data/prc-province-registry.json').divisions) {
    place(division.divisionId, CHINA_CODES[division.divisionId] ?? ['CHN', 'CN'], [division.capitalPrimary, ...(division.capitalAliases ?? [])]);
  }
  if (missing.length) throw new Error(`No point for: ${missing.join(', ')}. Add each to FIXES.`);
  const unchecked = byOtherName.filter((line) => !OTHER_NAMES_CHECKED.includes(line.split(':')[0]));
  if (unchecked.length) throw new Error(`Found by another name; check each, then add it to FIXES or OTHER_NAMES_CHECKED:\n${unchecked.join('\n')}`);

  const ids = Object.keys(points).sort();
  const file = {
    note: 'Capital points as [lat, lng], by place id. Natural Earth 10m populated places (public domain), and Wikidata (CC0) for the few it lacks. Built by scripts/build-capital-points.ts.',
    source: { naturalEarth: PLACES_URL, wikidata: fromElsewhere.sort() },
    points: Object.fromEntries(ids.map((id) => [id, points[id]])),
  };
  fs.writeFileSync(OUTPUT, `${JSON.stringify(file, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1, $2]')}\n`);
  console.log(`${ids.length} capitals, ${fromElsewhere.length} from Wikidata: ${path.relative(ROOT, OUTPUT)}`);
};

await main();
