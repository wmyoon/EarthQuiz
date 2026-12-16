// What the public pages say about places: read from the app's own data files (public/data) when the pages are drawn,
// so the two can't disagree.
import type { FactsFile, PlaceFacts } from '../data/facts';
import { decodeGlobe, type GlobeFile, type GlobeShapes } from '../data/globe';
import { decodeOutline, type OutlineFile, type PlaceOutline } from '../data/outlines';
import { normalizeChina, normalizeWorld } from '../lib/registry';
import { decodeRegistryShapes } from '../lib/registryArcs';
import { shortEnglishName } from '../lib/strings';
import type { GeoRegistryBundle, GeoScope, GeoUnitRecord, RegionGeometry } from '../types';

export type ScopeData = {
  scope: GeoScope;
  /** Every place the games ask about, A to Z. */
  units: GeoUnitRecord[];
  factsFile: FactsFile;
  facts: Map<string, PlaceFacts>;
  /** The coarse shapes of the app's globe, for maps of a whole region or more. Closer up, a place's own shape is used. */
  shapes: GlobeShapes;
  /** Land the games don't ask about, in as much detail as the places' own shapes. */
  otherLand: RegionGeometry[];
  /** The World's accurate outlines, for a place drawn on its own. A province is drawn as the map has it. */
  outlines: Map<string, PlaceOutline>;
};
export type SiteData = Record<GeoScope, ScopeData>;

/** A place's name, as the app's tables have it. */
export const nameOf = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);
/** "The Gambia" is listed under G. */
const listedAs = (unit: GeoUnitRecord): string => nameOf(unit).replace(/^The /, '');

/** Names that take "the" in a sentence, and the ones that are plural: "the Bahamas are". */
const THE = new Set('ARE BHS CAF COG COM CYM CZE DOM FRO GBR GMB IMN MDV MHL MNP NLD PHL SLB TCA USA VGB VIR'.split(' '));
const PLURAL = new Set('BHS COM CYM FRO MDV MHL MNP SLB TCA VGB VIR'.split(' '));
/** A place's name in a sentence. */
export const inText = (unit: GeoUnitRecord): string => `${THE.has(unit.id) ? 'the ' : ''}${listedAs(unit)}`;
export const isPlural = (unit: GeoUnitRecord): boolean => PLURAL.has(unit.id);
export const capitalised = (text: string): string => text[0].toUpperCase() + text.slice(1);

/**
 * The address of a place's own page: "world/france", "china/guangdong". An address is for good: if a name changes, the
 * old one needs a line in public/_redirects. Taiwan has no page: the app makes no new statement about its status
 * (engine/facts.ts), so it is only in the lists of what the China games ask about.
 */
export const pathOf = (unit: GeoUnitRecord): string | null =>
  unit.id === 'CN-TW'
    ? null
    : `${unit.id.startsWith('CN-') ? 'china' : 'world'}/${listedAs(unit)
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z]+/g, '-')}`;

/** A small number in words: "five places", but "10 questions". */
export const inWords = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);

/** "A", "A and B", "A, B and C". */
export const listed = (items: string[], last = 'and'): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;

/** `read` gives one file of public/data, parsed. */
export const siteData = (read: (file: string) => unknown): SiteData => {
  const scope = (name: GeoScope, { units, contextLand = [] }: GeoRegistryBundle, outlines: Record<string, OutlineFile> = {}): ScopeData => {
    const factsFile = read(`${name}-facts.json`) as FactsFile;
    return {
      scope: name,
      units: [...units].sort((a, b) => listedAs(a).localeCompare(listedAs(b), 'en')),
      factsFile,
      facts: new Map(factsFile.units.map((place) => [place.id, place])),
      shapes: decodeGlobe(read(`${name}-globe.json`) as GlobeFile),
      otherLand: contextLand.map(({ geometry }) => geometry),
      outlines: new Map(Object.entries(outlines).map(([id, file]) => [id, decodeOutline(file)])),
    };
  };
  const world = read('country-registry.min.json') as Parameters<typeof normalizeWorld>[0];
  const china = read('prc-province-registry.min.json') as Parameters<typeof normalizeChina>[0];
  return {
    world: scope('world', normalizeWorld(decodeRegistryShapes(world)), read('outlines.json') as Record<string, OutlineFile>),
    china: scope('china', normalizeChina(decodeRegistryShapes(china))),
  };
};

/** The places with the most people, or the most land, largest first. */
export const top = (units: GeoUnitRecord[], of: 'population' | 'areaKm2', count: number): GeoUnitRecord[] =>
  [...units].sort((a, b) => b[of].value - a[of].value).slice(0, count);

/** Where a place comes among the others, 1 for the most. Two with the same figure share a place. */
export const rankOf = (unit: GeoUnitRecord, units: GeoUnitRecord[], of: 'population' | 'areaKm2'): number =>
  units.filter((other) => other[of].value > unit[of].value).length + 1;
