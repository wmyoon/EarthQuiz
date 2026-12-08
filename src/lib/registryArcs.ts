// Decoder for the shapes in public/data/*-registry.min.json, written by scripts/encode-registries.mjs.
// Shapes are stored as shared arcs (a border between two neighbours once, not twice): integer points on a
// 1/quantization-degree grid, delta-encoded [x0, y0, dx1, dy1, ...]. A ring lists arc references (i = arc i
// forwards, ~i = arc i reversed) and consecutive arcs share their end point. Decoding gives exactly the
// coordinates (same rings, same start points, same order) the plain file had. Plain geometry (a file
// without `topology`, or the full-resolution dev file) passes through unchanged.
import { RegionGeometry } from '../types';

type ArcRef = number;
type EncodedGeometry =
  | { type: 'Polygon'; arcs: ArcRef[][] }
  | { type: 'MultiPolygon'; arcs: ArcRef[][][] };
type MaybeEncoded = RegionGeometry | EncodedGeometry;

export type RegistryTopology = { quantization: number; arcs: number[][] };

type Shaped = { geometry?: unknown; outlineGeometry?: unknown };
type EncodedBundle = {
  topology?: RegistryTopology;
  countries?: Shaped[];
  divisions?: Shaped[];
  contextLand?: Array<{ geometry?: unknown }>;
};

const decodeArcs = ({ quantization: q, arcs }: RegistryTopology): number[][][] =>
  arcs.map((flat) => {
    const points: number[][] = new Array(flat.length / 2);
    let x = 0;
    let y = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x += flat[i];
      y += flat[i + 1];
      points[i / 2] = [x / q, y / q];
    }
    return points;
  });

/** Replaces every encoded geometry in the bundle with plain GeoJSON coordinates, in place, and returns it. */
export const decodeRegistryShapes = <T extends object>(bundle: T): T => {
  const encoded = bundle as EncodedBundle;
  if (!encoded.topology) return bundle;
  const arcs = decodeArcs(encoded.topology);
  const ring = (refs: ArcRef[]): number[][] => {
    const out: number[][] = [];
    for (let i = 0; i < refs.length; i += 1) {
      const ref = refs[i];
      const points = arcs[ref < 0 ? ~ref : ref];
      const n = points.length;
      for (let j = i === 0 ? 0 : 1; j < n; j += 1) out.push(points[ref < 0 ? n - 1 - j : j]);
    }
    return out;
  };
  const decode = (geometry: unknown): unknown => {
    const g = geometry as MaybeEncoded | undefined;
    if (!g || !('arcs' in g)) return geometry;
    return g.type === 'Polygon'
      ? { type: 'Polygon', coordinates: g.arcs.map(ring) }
      : { type: 'MultiPolygon', coordinates: g.arcs.map((polygon) => polygon.map(ring)) };
  };
  for (const unit of [...(encoded.countries ?? []), ...(encoded.divisions ?? [])]) {
    unit.geometry = decode(unit.geometry);
    if (unit.outlineGeometry) unit.outlineGeometry = decode(unit.outlineGeometry);
  }
  for (const land of encoded.contextLand ?? []) land.geometry = decode(land.geometry);
  delete encoded.topology;
  return bundle;
};
