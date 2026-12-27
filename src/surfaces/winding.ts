// Ring orientation for the 3D globe's land, landBuild.ts (kept free of three.js so it can be unit-tested).
import { RegionGeometry } from '../types';

/** Planar signed area in lng/lat: > 0 counter-clockwise. */
const signedArea = (ring: number[][]): number => {
  let sum = 0;
  for (let i = 1; i < ring.length; i += 1) sum += (ring[i - 1][0] * ring[i][1]) - (ring[i][0] * ring[i - 1][1]);
  return sum / 2;
};

/**
 * d3-geo winding (outer rings clockwise, holes counter-clockwise), which three-globe's polygon layer
 * uses to triangulate on the sphere. A ring the other way round is read as its complement: the whole
 * sphere except that country. Some outer rings in the data run counter-clockwise, which was enough to
 * paint the entire globe. (This is the opposite of RFC 7946; on a sphere, d3's rule is the one that
 * matters here.)
 */
export const rewindForD3 = (geometry: RegionGeometry): RegionGeometry => {
  const fix = (polygon: number[][][]): number[][][] =>
    polygon.map((ring, index) => {
      const ccw = signedArea(ring) > 0;
      const wantCcw = index !== 0;
      return ccw === wantCcw ? ring : [...ring].reverse();
    });
  return geometry.type === 'Polygon'
    ? { type: 'Polygon', coordinates: fix(geometry.coordinates as number[][][]) }
    : { type: 'MultiPolygon', coordinates: (geometry.coordinates as number[][][][]).map(fix) };
};

