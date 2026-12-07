// Builds the land of the 3D globe: every polygon's cap (the same ConicPolygonGeometry three-globe
// uses, so shapes and curvature are unchanged) and its outline, packed into plain arrays. No three.js
// objects, so it can run in a worker (landWorker.ts) and the result can be shared by every globe.
import ConicPolygonGeometry from 'three-conic-polygon-geometry';
import { GlobeShapes } from '../data/globe';
import { RegionGeometry } from '../types';
import { rewindForD3 } from './winding';

/** three-globe's globe radius: its layers and camera all work in these units. */
export const GLOBE_RADIUS = 100;
export type LandPart = { id: string; context: boolean; rings: number[][][] };

/** Positions and indices for the caps; vertex ranges per place id; border segments. */
export type LandBuffers = {
  positions: Float32Array;
  index: Uint32Array;
  ranges: Map<string, Array<[start: number, count: number]>>;
  contextIds: Set<string>;
  lines: Float32Array;
};

const polygonsOf = (geometry: RegionGeometry): number[][][][] =>
  geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);

const partsCache = new WeakMap<GlobeShapes, LandPart[]>();
/** One entry per polygon (islands separately), wound for the sphere as three-globe needs. */
export const landParts = (shapes: GlobeShapes): LandPart[] => {
  const cached = partsCache.get(shapes);
  if (cached) return cached;
  const parts: LandPart[] = [];
  for (const [id, geometry] of shapes.units) {
    for (const rings of polygonsOf(rewindForD3(geometry))) parts.push({ id, context: false, rings });
  }
  for (const land of shapes.contextLand) {
    for (const rings of polygonsOf(rewindForD3(land.geometry))) parts.push({ id: `ctx:${land.name}`, context: true, rings });
  }
  partsCache.set(shapes, parts);
  return parts;
};

const toXyz = (lng: number, lat: number, out: number[]): void => {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  out.push(GLOBE_RADIUS * Math.sin(phi) * Math.cos(theta), GLOBE_RADIUS * Math.cos(phi), GLOBE_RADIUS * Math.sin(phi) * Math.sin(theta));
};

/** Border segments for one ring, split so no segment spans more than `resolution` degrees of arc. */
const ringSegments = (ring: number[][], resolution: number, out: number[]): void => {
  const point: number[] = [];
  let prev: number[] | null = null;
  for (const [lng, lat] of ring) {
    point.length = 0;
    toXyz(lng, lat, point);
    if (prev) {
      const [ax, ay, az] = prev;
      const [bx, by, bz] = point;
      const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / (GLOBE_RADIUS * GLOBE_RADIUS)));
      const angle = Math.acos(cos);
      const steps = Math.max(1, Math.ceil(((angle * 180) / Math.PI) / resolution));
      let px = ax;
      let py = ay;
      let pz = az;
      for (let s = 1; s <= steps; s += 1) {
        let x = bx;
        let y = by;
        let z = bz;
        if (s < steps) {
          // Spherical interpolation, so long straight edges follow the globe instead of cutting into it.
          const t = s / steps;
          const sin = Math.sin(angle);
          const wa = Math.sin((1 - t) * angle) / sin;
          const wb = Math.sin(t * angle) / sin;
          x = wa * ax + wb * bx;
          y = wa * ay + wb * by;
          z = wa * az + wb * bz;
        }
        out.push(px, py, pz, x, y, z);
        px = x;
        py = y;
        pz = z;
      }
    }
    prev = [...point];
  }
};

/** Builds caps and borders for these parts (the slow step: ~0.15 s for the world on an M1). */
export const buildLandBuffers = (parts: LandPart[], resolution: number): LandBuffers => {
  const positions: number[] = [];
  const index: number[] = [];
  const lines: number[] = [];
  const ranges = new Map<string, Array<[number, number]>>();
  const contextIds = new Set<string>();
  for (const part of parts) {
    const geometry = new ConicPolygonGeometry(part.rings, 0, GLOBE_RADIUS, false, true, false, resolution);
    const pos = geometry.getAttribute('position').array as ArrayLike<number>;
    const idx = geometry.getIndex()?.array as ArrayLike<number>;
    const base = positions.length / 3;
    for (let i = 0; i < pos.length; i += 1) positions.push(pos[i]);
    for (let i = 0; i < idx.length; i += 1) index.push(idx[i] + base);
    geometry.dispose();
    const list = ranges.get(part.id) ?? [];
    list.push([base, pos.length / 3]);
    ranges.set(part.id, list);
    if (part.context) contextIds.add(part.id);
    for (const ring of part.rings) ringSegments(ring, resolution, lines);
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index), ranges, contextIds, lines: new Float32Array(lines) };
};

/** LandBuffers as a worker message: typed arrays are transferred, the rest is cloned. */
export type LandMessage = Omit<LandBuffers, 'ranges' | 'contextIds'> & { ranges: Array<[string, Array<[number, number]>]>; contextIds: string[] };
export const toMessage = (b: LandBuffers): LandMessage => ({ ...b, ranges: [...b.ranges], contextIds: [...b.contextIds] });
