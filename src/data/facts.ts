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

export const loadFacts = async (scope: GeoScope): Promise<FactsFile> => {
  const response = await fetch(dataUrl(scope, 'facts'));
  if (!response.ok) {
    throw new Error(`Could not load the ${scope} facts`);
  }
  return (await response.json()) as FactsFile;
};
