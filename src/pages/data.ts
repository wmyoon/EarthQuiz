// What the public pages say about places: read from the app's own data files (public/data) when the pages are drawn,
// so the two can't disagree.
import type { FactsFile, PlaceFacts } from '../data/facts';
import { decodeGlobe, type GlobeFile, type GlobeShapes } from '../data/globe';
import { normalizeChina, normalizeWorld } from '../lib/registry';
import { decodeRegistryShapes } from '../lib/registryArcs';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope, GeoUnitRecord } from '../types';

export type ScopeData = {
  /** Every place the games ask about, A to Z. */
  units: GeoUnitRecord[];
  facts: Map<string, PlaceFacts>;
  /** The coarse shapes of the app's globe, for the maps. */
  shapes: GlobeShapes;
};
export type SiteData = Record<GeoScope, ScopeData>;

/** A place's name, as the app's tables have it. */
export const nameOf = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);
/** "The Gambia" is listed under G. */
const listedAs = (unit: GeoUnitRecord): string => nameOf(unit).replace(/^The /, '');

/** A small number in words: "five places", but "10 questions". */
export const inWords = (n: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);

/** `read` gives one file of public/data, parsed. */
export const siteData = (read: (file: string) => unknown): SiteData => {
  const scope = (name: GeoScope, units: GeoUnitRecord[]): ScopeData => ({
    units: [...units].sort((a, b) => listedAs(a).localeCompare(listedAs(b), 'en')),
    facts: new Map((read(`${name}-facts.json`) as FactsFile).units.map((place) => [place.id, place])),
    shapes: decodeGlobe(read(`${name}-globe.json`) as GlobeFile),
  });
  const world = read('country-registry.min.json') as Parameters<typeof normalizeWorld>[0];
  const china = read('prc-province-registry.min.json') as Parameters<typeof normalizeChina>[0];
  return {
    world: scope('world', normalizeWorld(decodeRegistryShapes(world)).units),
    china: scope('china', normalizeChina(decodeRegistryShapes(china)).units),
  };
};

/** The places with the most people, or the most land, largest first. */
export const top = (units: GeoUnitRecord[], of: 'population' | 'areaKm2', count: number): GeoUnitRecord[] =>
  [...units].sort((a, b) => b[of].value - a[of].value).slice(0, count);
