// Shared by the unit-test suites in this folder (MNT-1, 14 Dec 2026): the test shape, assertions, an in-memory
// localStorage, sample units and the shipped data.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { sampleChinaRegistry } from '../../src/data/sample-china-registry.ts';
import { sampleWorldRegistry } from '../../src/data/sample-world-registry.ts';
import { normalizeChina, normalizeWorld } from '../../src/lib/registry.ts';
import { decodeRegistryShapes } from '../../src/lib/registryArcs.ts';
import type { GlobeFile } from '../../src/data/globe.ts';
import type { GraphFile } from '../../src/data/graph.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import type { GeoUnitRecord } from '../../src/types.ts';

/** In-memory localStorage, so the real store code runs under Node. */
export const memoryStorage = (): void => {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
};

export type TestCase = {
  name: string;
  run: () => void | Promise<void>;
};

export const assertEqual = <T>(actual: T, expected: T, message: string): void => {
  if (actual !== expected) {
    throw new Error(`${message} (expected: ${String(expected)}, actual: ${String(actual)})`);
  }
};

// An assertion function, so the typecheck knows what a passed check proves (audit C-05, 13 Dec 2026).
export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const sampleUnit = (units: GeoUnitRecord[], id: string): GeoUnitRecord => {
  const unit = units.find((candidate) => candidate.id === id);
  if (!unit) throw new Error('Missing required sample units, cannot run tests.');
  return unit;
};
export const usa = sampleUnit(sampleWorldRegistry.units, 'USA');
export const palau = sampleUnit(sampleWorldRegistry.units, 'PLW');
export const guangdong = sampleUnit(sampleChinaRegistry.units, 'CN-GD');

// The shipped browser data, so determinism and distance tests run on what players actually get.
// Registries are arc-encoded on disk (A4); decodeRegistryShapes leaves other files as they are.
export const readData = (file: string) => decodeRegistryShapes(JSON.parse(fs.readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')));
export const realWorld = normalizeWorld(readData('country-registry.min.json'));
export const realChina = normalizeChina(readData('prc-province-registry.min.json'));
export const globeFile = (scope: string) => readData(`${scope}-globe.json`) as GlobeFile;
export const graphFile = (scope: string) => readData(`${scope}-graph.json`) as GraphFile;
export const factsFile = (scope: string) => readData(`${scope}-facts.json`) as FactsFile;
export const gzipKb = (file: string) => zlib.gzipSync(fs.readFileSync(new URL(`../../public/data/${file}`, import.meta.url)), { level: 9 }).length / 1000;
export const GOLDEN_WORLD_DAILY_1 = 'outline:CHE,capital:THA,area:SVK,population:SRB,location:MAR';
