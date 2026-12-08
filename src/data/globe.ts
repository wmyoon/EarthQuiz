// Decoder for public/data/*-globe.json: coarse display shapes stored as shared, delta-encoded arcs.
// The globe set is for drawing (3D globe, first paint). Scoring always uses the detailed registry.
import { GeoScope, RegionGeometry } from '../types';

/** Arc reference: i = arc i forwards, ~i (−i−1) = arc i reversed. */
type ArcRef = number;
type EncodedPolygons = ArcRef[][][];

export type GlobeFile = {
  scope: GeoScope;
  version: number;
  generatedAt: string;
  quantization: number;
  arcs: number[][];
  units: Array<{ id: string; polygons: EncodedPolygons }>;
  contextLand: Array<{ name: string; polygons: EncodedPolygons }>;
};

export type GlobeShapes = {
  scope: GeoScope;
  units: Map<string, RegionGeometry>;
  contextLand: Array<{ name: string; geometry: RegionGeometry }>;
};

const decodeArcs = (file: GlobeFile): number[][][] =>
  file.arcs.map((flat) => {
    const points: number[][] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x = i === 0 ? flat[0] : x + flat[i];
      y = i === 0 ? flat[1] : y + flat[i + 1];
      points.push([x / file.quantization, y / file.quantization]);
    }
    return points;
  });

const decodePolygons = (polygons: EncodedPolygons, arcs: number[][][]): RegionGeometry => {
  const arcPoints = (ref: ArcRef): number[][] => (ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref]);
  const coordinates = polygons.map((rings) =>
    rings.map((refs) => {
      const ring: number[][] = [];
      refs.forEach((ref, i) => ring.push(...(i === 0 ? arcPoints(ref) : arcPoints(ref).slice(1))));
      return ring;
    }),
  );
  return coordinates.length === 1 ? { type: 'Polygon', coordinates: coordinates[0] } : { type: 'MultiPolygon', coordinates };
};

export const decodeGlobe = (file: GlobeFile): GlobeShapes => {
  const arcs = decodeArcs(file);
  return {
    scope: file.scope,
    units: new Map(file.units.map((unit) => [unit.id, decodePolygons(unit.polygons, arcs)])),
    contextLand: file.contextLand.map((land) => ({ name: land.name, geometry: decodePolygons(land.polygons, arcs) })),
  };
};

const fileName = (scope: GeoScope, kind: 'globe' | 'graph' | 'facts'): string => `${scope}-${kind}.json`;

export const dataUrl = (scope: GeoScope, kind: 'globe' | 'graph' | 'facts'): string =>
  `${import.meta.env?.BASE_URL ?? '/'}data/${fileName(scope, kind)}`;

/** The raw file text, one download per scope per page load. The land worker gets this same text,
 *  so the page and the worker share a single request. Failures aren't kept. */
const textCache = new Map<GeoScope, Promise<string>>();
export const loadGlobeText = (scope: GeoScope): Promise<string> => {
  let pending = textCache.get(scope);
  if (!pending) {
    pending = fetch(dataUrl(scope, 'globe'))
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load the ${scope} globe shapes`);
        return response.text();
      })
      .catch((error: unknown) => {
        textCache.delete(scope);
        throw error;
      });
    textCache.set(scope, pending);
  }
  return pending;
};

/** One decode per scope per page load, shared by every globe and map. Failures aren't kept. */
const globeCache = new Map<GeoScope, Promise<GlobeShapes>>();
export const loadGlobe = (scope: GeoScope): Promise<GlobeShapes> => {
  let pending = globeCache.get(scope);
  if (!pending) {
    pending = loadGlobeText(scope)
      .then((text) => decodeGlobe(JSON.parse(text) as GlobeFile))
      .catch((error: unknown) => {
        globeCache.delete(scope);
        throw error;
      });
    globeCache.set(scope, pending);
  }
  return pending;
};
