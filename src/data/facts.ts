// Facts file (public/data/*-facts.json): everything about a place except its shape, small enough to
// load before the detailed geometry (≈19 kB gzip World, ≈5 kB China).
import { GeoScope, Point } from '../types';
import { dataUrl } from './globe';

export type FactNeighbour = { id: string; kind: 'land' | 'bridge' | 'tunnel'; borderKm?: number; via?: string; /** A land border added by hand (too short for the shapes to share a vertex). */ source?: string };

export type PlaceFacts = {
  id: string;
  code?: string;
  name: string;
  nameLocal?: string;
  type?: string;
  region: string;
  aliases: string[];
  capital: string;
  capitalAliases: string[];
  /** Where the capital is (scripts/build-capital-points.ts). Missing only in a facts file from before 21 Dec 2026. */
  capitalPoint?: Point;
  population: { value: number; year?: number; refDate?: string; source?: string };
  area: { value: number; year?: number; refDate?: string; source?: string };
  centroid: Point;
  labelPoint?: Point;
  neighbours: FactNeighbour[];
  /** World only. */
  landlocked?: boolean;
  landlockedSource?: string;
  enclaveOf?: string;
};

export type FactsFile = {
  scope: GeoScope;
  version: number;
  generatedAt: string;
  source: Record<string, string>;
  dataNote?: string;
  units: PlaceFacts[];
};

// One download per scope for the page's life, forgotten if it fails so the next ask tries again, as loadGlobe
// does (audit P-04, 13 Dec 2026: Home fetched and parsed the file again on every return to the app). Callers
// only read it.
const factsCache = new Map<GeoScope, Promise<FactsFile>>();
const factsLoaded = new Map<GeoScope, FactsFile>();

/** The facts if this page has them already, without waiting: a screen can then draw with them at its first picture. */
export const peekFacts = (scope: GeoScope): FactsFile | null => factsLoaded.get(scope) ?? null;

export const loadFacts = (scope: GeoScope): Promise<FactsFile> => {
  let pending = factsCache.get(scope);
  if (!pending) {
    pending = fetch(dataUrl(scope, 'facts'))
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load the ${scope} facts`);
        const file = (await response.json()) as FactsFile;
        factsLoaded.set(scope, file);
        return file;
      })
      .catch((error: unknown) => {
        factsCache.delete(scope);
        throw error;
      });
    factsCache.set(scope, pending);
  }
  return pending;
};
