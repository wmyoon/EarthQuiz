// How Home's globe is seen at a moment, as plain numbers: what a drawing laid over it (screens/GlobePaint.tsx) needs to
// put a place where the globe under it has that place. One rule for both globes: the flat one is seen from infinitely
// far away, the 3D one by a camera a short way off, for which what is nearer is larger.
import type { Point, RegionGeometry } from '../types';

const RAD = Math.PI / 180;

export type GlobeLens = {
  /** The place in the middle of the picture. North is up. */
  lng: number;
  lat: number;
  /** How far the eye is from the globe's middle, in the globe's radii: Infinity for a flat drawing. */
  eye: number;
  /** px: how large something one radius long is drawn, one radius from the eye (or at any distance, on a flat drawing). */
  scale: number;
  /** How far the land is from the globe's middle, in radii (the 3D globe's stands a little over its sea). */
  ground: number;
};

/** A place as a point of a ball of radius 1: x towards 0° east on the equator, y towards 90° east, z towards the north pole. */
export const onBall = (lng: number, lat: number): [number, number, number] => {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lng * RAD), c * Math.sin(lng * RAD), Math.sin(lat * RAD)];
};

/** Puts points of the ball (onBall) into the picture: px from its middle, x to the right and y down. */
export type Put = {
  /** Writes where the point is into `out` at `at`. One behind the globe is held on its rim. Says whether it is in front. */
  (x: number, y: number, z: number, out: Float32Array | number[], at: number): boolean;
};

export const putter = ({ lng, lat, eye, scale, ground }: GlobeLens): Put => {
  const [cl, sl] = [Math.cos(lng * RAD), Math.sin(lng * RAD)];
  const [cp, sp] = [Math.cos(lat * RAD), Math.sin(lat * RAD)];
  const far = Number.isFinite(eye);
  /** The rim: how far towards the eye it is, and how far from the line of sight, in radii. */
  const rim = far ? (ground * ground) / eye : 0;
  const rimR = Math.sqrt(ground * ground - rim * rim);
  const rimScale = far ? scale / (eye - rim) : scale;
  return (x, y, z, out, at) => {
    const a = x * cl + y * sl;
    const right = y * cl - x * sl;
    const up = cp * z - sp * a;
    const near = ground * (sp * z + cp * a);
    if (near < rim) {
      const m = Math.hypot(right, up) || 1;
      out[at] = (right / m) * rimR * rimScale;
      out[at + 1] = (-up / m) * rimR * rimScale;
      return false;
    }
    const by = ground * (far ? scale / (eye - near) : scale);
    out[at] = right * by;
    out[at + 1] = -up * by;
    return true;
  };
};

/** Where one place is in the picture (px from its middle, y down), and whether it is on the side in view. */
export const placeInPicture = (lens: GlobeLens, { lng, lat }: Point): { x: number; y: number; front: boolean } => {
  const out: number[] = [];
  const front = putter(lens)(...onBall(lng, lat), out, 0);
  return { x: out[0], y: out[1], front };
};

/** The longest an edge may be on the 3D globe, in degrees on the flat map (surfaces/landBuild.ts splits its land's edges the same way). */
const LONGEST_EDGE = 0.5;

/**
 * A place's outline as rings of points of the ball. `split`: its long edges have points added along them, as the 3D
 * globe's land has (an edge is straight on the flat map: along the 49th parallel, say). The flat globe draws them
 * straight, so what is laid over that one is left as it is too.
 */
export const ringsOnBall = (geometry: RegionGeometry, split: boolean): Float32Array[] => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  return polygons.flat().map((ring) => {
    const points: number[] = [];
    ring.forEach(([lng, lat], i) => {
      if (split && i) {
        const [fromLng, fromLat] = ring[i - 1];
        const length = Math.hypot(lng - fromLng, lat - fromLat);
        // Over half the map's width is a step from one side of the map to the other.
        const steps = length > 180 ? 1 : Math.ceil(length / LONGEST_EDGE);
        for (let s = 1; s < steps; s += 1) points.push(...onBall((fromLng * (steps - s) + lng * s) / steps, (fromLat * (steps - s) + lat * s) / steps));
      }
      points.push(...onBall(lng, lat));
    });
    return Float32Array.from(points);
  });
};
