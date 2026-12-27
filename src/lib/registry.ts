import { sampleChinaRegistry } from '../data/sample-china-registry';
import { sampleWorldRegistry } from '../data/sample-world-registry';
import { WORLD_ALIASES } from '../data/world-aliases';
import { noteLoad, noteProblem } from '../beta/noticed';
import { interiorPoint } from './geo';
import { decodeRegistryShapes } from './registryArcs';
import { FactsFile } from '../data/facts';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, RegionGeometry } from '../types';

type WorldCountryRaw = {
  iso3: string;
  name: string;
  aliases?: string[];
  continent?: string;
  capital: string;
  capitalAliases?: string[];
  centroid: { lat: number; lng: number };
  labelPoint?: { lat: number; lng: number };
  population: { value: number; year: number };
  area: { value: number; year: number };
  geometry: RegionGeometry;
};

type WorldBundleRaw = {
  version: string;
  generatedAt: string;
  boundaryModel: string;
  dataNote: string;
  source?: Record<string, string>;
  countries: WorldCountryRaw[];
  contextLand?: Array<{ name: string; geometry: RegionGeometry }>;
};

type ProvinceRaw = {
  divisionId: string;
  isoCode: string;
  nameEn: string;
  nameZh?: string;
  type: string;
  regionHint: string;
  aliases?: string[];
  capitalPrimary: string;
  capitalAliases?: string[];
  centroid: { lat: number; lng: number };
  labelPoint?: { lat: number; lng: number };
  population: { value: number; refDate: string; source?: string };
  areaKm2: { value: number; refDate: string; source?: string };
  geometry: RegionGeometry;
  /** A finer outline for screens that draw this place on its own (Macau: OSM land, add-macau-outline.mjs). */
  outlineGeometry?: RegionGeometry;
};

type ChinaBundleRaw = {
  version: string;
  generatedAt: string;
  boundaryModel: string;
  dataNote: string;
  referenceYear?: number;
  source?: Record<string, string>;
  divisions: ProvinceRaw[];
};

const hasGeometry = (geometry: RegionGeometry | undefined): geometry is RegionGeometry =>
  Boolean(geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'));

// Source data occasionally carries placeholder strings as aliases (e.g. "Administrative unit not available").
const cleanAliases = (aliases: string[] | undefined): string[] =>
  (aliases ?? []).filter((alias) => alias && !/not available/i.test(alias));

/** Keeps the polygons whose bounding-box centre lies inside the frame. */
const framedGeometry = (geometry: RegionGeometry, [minLng, minLat, maxLng, maxLat]: [number, number, number, number]): RegionGeometry => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  const kept = polygons.filter((polygon) => {
    const xs = polygon[0].map((p) => p[0]);
    const ys = polygon[0].map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    return cx >= minLng && cx <= maxLng && cy >= minLat && cy <= maxLat;
  });
  return kept.length ? { type: 'MultiPolygon', coordinates: kept } : geometry;
};

const isFinitePoint = (point: { lat: number; lng: number } | undefined): point is { lat: number; lng: number } =>
  Boolean(point && Number.isFinite(point.lat) && Number.isFinite(point.lng));

/**
 * Display name, accepted names and capitals for a World country: the registry's names with the curated
 * corrections in world-aliases.ts. Shared by the full registry and the light facts file, so both give
 * identical units (the Daily Challenge depends on it).
 */
export const worldNames = (country: {
  iso3: string;
  name: string;
  aliases?: string[];
  capital: string;
  capitalAliases?: string[];
}): Pick<GeoUnitRecord, 'name' | 'aliases' | 'capitalPrimary' | 'capitalAliases'> => {
  const extra = WORLD_ALIASES[country.iso3] ?? {};
  const name = extra.display ?? country.name;
  const capital = extra.capital ?? country.capital;
  const unique = (values: string[], exclude: string): string[] => [...new Set(values)].filter((v) => v && v !== exclude);
  return {
    name,
    aliases: unique([country.name, ...cleanAliases(country.aliases), ...(extra.names ?? [])], name),
    capitalPrimary: capital,
    capitalAliases: unique([country.capital, ...(country.capitalAliases ?? []), ...(extra.capitals ?? [])], capital),
  };
};

export const normalizeWorld = (bundle: WorldBundleRaw): GeoRegistryBundle => {
  const units: GeoUnitRecord[] = (bundle.countries ?? [])
    .filter((country) => country.iso3 && country.name && country.capital)
    .filter((country) => hasGeometry(country.geometry))
    .filter((country) => isFinitePoint(country.centroid))
    .filter((country) => Number.isFinite(country.population?.value) && Number.isFinite(country.area?.value))
    .map((country) => {
      const extra = WORLD_ALIASES[country.iso3] ?? {};
      return {
      id: country.iso3,
      code: country.iso3,
      ...worldNames(country),
      kind: 'country',
      regionHint: country.continent || 'Unknown',
      centroid: country.centroid,
      labelPoint: interiorPoint(country.geometry, isFinitePoint(country.labelPoint) ? country.labelPoint : country.centroid),
      population: {
        value: country.population.value,
        refDate: String(country.population.year),
      },
      areaKm2: {
        value: country.area.value,
        refDate: String(country.area.year),
      },
      geometry: country.geometry,
      outlineGeometry: extra.outlineFrame ? framedGeometry(country.geometry, extra.outlineFrame) : undefined,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    scope: 'world',
    title: 'World Countries',
    version: bundle.version || 'unknown',
    generatedAt: bundle.generatedAt || new Date().toISOString(),
    boundaryModel: bundle.boundaryModel || 'Natural Earth Admin 0',
    dataNote: `${bundle.dataNote || 'World country registry.'} Areas: World Bank, with corrections from the CIA World Factbook where that series is wrong. Monaco boundary © OpenStreetMap contributors (ODbL), via geoBoundaries.`,
    referenceLabel: 'Latest available year per country',
    source: bundle.source ?? {},
    units,
    contextLand: (bundle.contextLand ?? []).filter((item) => hasGeometry(item.geometry)),
  };
};

export const normalizeChina = (bundle: ChinaBundleRaw): GeoRegistryBundle => {
  const units: GeoUnitRecord[] = (bundle.divisions ?? [])
    .filter((division) => division.divisionId && division.nameEn && division.capitalPrimary)
    .filter((division) => hasGeometry(division.geometry))
    .filter((division) => isFinitePoint(division.centroid))
    .filter((division) => Number.isFinite(division.population?.value) && Number.isFinite(division.areaKm2?.value))
    .map((division) => ({
      id: division.divisionId,
      code: division.isoCode || division.divisionId,
      name: division.nameEn,
      nameLocal: division.nameZh,
      aliases: cleanAliases(division.aliases),
      kind: division.type || 'province',
      regionHint: division.regionHint || 'China',
      capitalPrimary: division.capitalPrimary,
      capitalAliases: division.capitalAliases ?? [],
      centroid: division.centroid,
      labelPoint: interiorPoint(division.geometry, division.labelPoint ?? division.centroid),
      population: division.population,
      areaKm2: division.areaKm2,
      geometry: division.geometry,
      outlineGeometry: hasGeometry(division.outlineGeometry) ? division.outlineGeometry : undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    scope: 'china',
    title: 'China Provinces',
    version: bundle.version || 'unknown',
    generatedAt: bundle.generatedAt || new Date().toISOString(),
    boundaryModel: bundle.boundaryModel || 'China ADM1',
    dataNote: bundle.dataNote || 'China province registry.',
    referenceLabel: bundle.referenceYear ? `Reference year ${bundle.referenceYear}` : 'Source-specific dates',
    source: bundle.source ?? {},
    units,
  };
};

/**
 * Beta: the registry each scope was played with, as the first 16 hex characters of SHA-256 over the file's
 * exact bytes as served (api/contract.ts, DailyPostRequest.dataVersion). Null until loaded, or without Web Crypto.
 */
const dataVersions = new Map<GeoScope, Promise<string | null>>();
export const registryDataVersion = (scope: GeoScope): Promise<string | null> => dataVersions.get(scope) ?? Promise.resolve(null);
/** The same, once worked out (null before): kept with a finished Daily, which is recorded synchronously (COR-5). */
const loadedVersions = new Map<GeoScope, string>();
export const loadedDataVersion = (scope: GeoScope): string | null => loadedVersions.get(scope) ?? null;
const hashBytes = async (bytes: ArrayBuffer): Promise<string | null> => {
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
};

const fetchJson = async <T,>(paths: string[], scope?: GeoScope): Promise<T | null> => {
  for (const path of paths) {
    try {
      // Default HTTP caching: registries are versioned build artefacts, so revisits should be instant.
      const response = await fetch(path);
      if (response.ok) {
        const bytes = await response.arrayBuffer();
        if (scope) {
          const version = hashBytes(bytes);
          dataVersions.set(scope, version);
          void version.then((v) => (v ? loadedVersions.set(scope, v) : loadedVersions.delete(scope)));
        }
        return JSON.parse(new TextDecoder().decode(bytes)) as T;
      }
    } catch {
      // try the next candidate
    }
  }

  return null;
};

const registryUrls = (scope: GeoScope): string[] => {
  // The simplified browser bundles (~0.7 MB gzipped, shapes as shared arcs). The full-resolution build
  // outputs (~17 MB) are only tried in dev, so a failed fetch in production can never pull 12 MB onto a phone.
  const base = import.meta.env.BASE_URL;
  const file = scope === 'world' ? 'country-registry' : 'prc-province-registry';
  const override = scope === 'world' ? import.meta.env.VITE_COUNTRY_REGISTRY_URL : import.meta.env.VITE_CHINA_REGISTRY_URL;
  const urls = [override, `${base}data/${file}.min.json`, import.meta.env.DEV ? `${base}data/${file}.json` : undefined];
  return urls.filter((url): url is string => Boolean(url));
};

/** One download and parse per scope per page load, shared by every screen. Failures aren't cached. */
const registryCache = new Map<GeoScope, Promise<GeoRegistryBundle>>();
export const loadRegistry = (scope: GeoScope): Promise<GeoRegistryBundle> => {
  const cached = registryCache.get(scope);
  if (cached) return cached;
  const asked = performance.now();
  const pending = fetchRegistry(scope).then(
    (bundle) => {
      noteLoad('map', performance.now() - asked);
      return bundle;
    },
    (error: unknown) => {
      registryCache.delete(scope);
      noteProblem('map');
      throw error;
    },
  );
  registryCache.set(scope, pending);
  return pending;
};

/** Loads one scope on demand so the first screen only waits for the scope the player picked. */
const fetchRegistry = async (scope: GeoScope): Promise<GeoRegistryBundle> => {
  if (scope === 'world') {
    const raw = await fetchJson<WorldBundleRaw>(registryUrls('world'), 'world');
    if (raw) {
      return normalizeWorld(decodeRegistryShapes(raw));
    }
  } else {
    const raw = await fetchJson<ChinaBundleRaw>(registryUrls('china'), 'china');
    if (raw) {
      return normalizeChina(decodeRegistryShapes(raw));
    }
  }

  // The bundled samples are a dev convenience only; in production a failed load must surface as an error
  // (with a retry) rather than silently swapping in a quiz of a few places.
  if (import.meta.env.DEV) {
    return scope === 'world' ? sampleWorldRegistry : sampleChinaRegistry;
  }

  throw new Error(`Could not load the ${scope} registry`);
};

export const loadRegistries = async (): Promise<Record<GeoScope, GeoRegistryBundle>> => {
  const [world, china] = await Promise.all([loadRegistry('world'), loadRegistry('china')]);
  return { world, china };
};

/** No shape: light units are never for drawing, nor for scoring a place on the map. */
const NO_GEOMETRY: RegionGeometry = { type: 'Polygon', coordinates: [] };

/**
 * Units built from the facts file (≈21 kB) instead of the detailed registry (≈550 kB), for screens
 * that need names, figures and points but no shapes (Home, Capital Flight; Silhouette and Size Off, which
 * draw outlines of their own). Same ids, names, figures and label points as the registry, so the Daily and those
 * games built from either are identical (tested).
 */
export const lightUnitsFromFacts = (facts: FactsFile): GeoUnitRecord[] =>
  facts.units
    .map((f): GeoUnitRecord => {
      const names =
        facts.scope === 'world'
          ? worldNames({ iso3: f.id, name: f.name, aliases: f.aliases, capital: f.capital, capitalAliases: f.capitalAliases })
          : { name: f.name, aliases: cleanAliases(f.aliases), capitalPrimary: f.capital, capitalAliases: f.capitalAliases ?? [] };
      return {
        id: f.id,
        code: f.code ?? f.id,
        ...names,
        nameLocal: f.nameLocal,
        kind: f.type ?? (facts.scope === 'world' ? 'country' : 'province'),
        regionHint: f.region,
        centroid: f.centroid,
        labelPoint: f.labelPoint ?? f.centroid,
        ...(f.capitalPoint ? { capitalPoint: f.capitalPoint } : {}),
        population: { value: f.population.value, refDate: String(f.population.refDate ?? f.population.year ?? '') },
        areaKm2: { value: f.area.value, refDate: String(f.area.refDate ?? f.area.year ?? '') },
        geometry: NO_GEOMETRY,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
