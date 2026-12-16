// The accurate outlines of the World places, for the screens that draw a place on its own: public/data/outlines/{ID}.json,
// about 1 kB each, and the same files in one, public/data/outlines.json. The maps, the globe and the scoring keep the
// registry's shapes. scripts/build-outlines.py makes them; their licence is public/data/outlines/LICENSE.txt (ODbL).
import { RegionGeometry } from '../types';

/**
 * One line of a coast or border: its points as text (see pointsOf), and 1 if this shape runs along it backwards.
 * Neighbours have the same text for the line between them, so their edges meet exactly.
 */
export type OutlineLine = [text: string, reversed?: 1];
/** Polygons, each a list of rings (the first is the edge, the others are holes), each a list of lines end to end. */
export type OutlineShape = OutlineLine[][][];

export type OutlineFile = {
  id: string;
  /** Silhouette's neighbour clues: what landNeighbours (engine/silhouette.ts) gives for this place, in the same order. */
  near: string[];
  /** Everything that is drawn: the islands that fit in the picture, each of them whole. */
  polygons: OutlineShape;
  /** Cyprus only: the part that counts as the place. The rest of the island is drawn in grey (WM, 16 Dec 2026). */
  counted?: OutlineShape;
  /**
   * France and Spain only: land that is left out of the picture but borders another place (French Guiana; Ceuta and
   * Melilla), for when this place is drawn beside that one.
   */
  away?: OutlineShape;
};

export type PlaceOutline = { near: string[]; geometry: RegionGeometry; counted?: RegionGeometry; away?: RegionGeometry };

/** The grids a line's points can be on, in degrees. Each line uses the coarsest one that can't be seen. */
const GRIDS = [5e-2, 2e-2, 1e-2, 5e-3, 2e-3, 1e-3, 5e-4, 2e-4, 1e-4, 5e-5, 2e-5, 1e-5, 5e-6, 2e-6, 1e-6];

/**
 * A line's points. The text is a list of whole numbers: first which grid, then the steps from point to point, east and
 * north in turn, with the sign in the lowest bit. Each character holds five bits of a number, lowest first, and a sixth
 * that says whether the number goes on. The characters are the 64 from # to c, without the backslash.
 */
const pointsOf = ([text, reversed]: OutlineLine): number[][] => {
  const numbers: number[] = [];
  let number = 0;
  let shift = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const bits = code > 92 ? code - 36 : code - 35;
    number |= (bits & 31) << shift;
    if (bits & 32) {
      shift += 5;
    } else {
      numbers.push(number);
      number = 0;
      shift = 0;
    }
  }
  const signed = (n: number): number => (n >>> 1) ^ -(n & 1);
  const grid = GRIDS[numbers[0]];
  const points: number[][] = [];
  let x = 0;
  let y = 0;
  for (let i = 1; i + 1 < numbers.length; i += 2) {
    x += signed(numbers[i]);
    y += signed(numbers[i + 1]);
    points.push([x * grid, y * grid]);
  }
  return reversed ? points.reverse() : points;
};

const ringOf = (lines: OutlineLine[]): number[][] => {
  // Each line starts where the one before it ended.
  const ring = lines.flatMap((line, i) => (i ? pointsOf(line).slice(1) : pointsOf(line)));
  // Two lines on different grids can round that meeting point differently: close the ring exactly.
  ring[ring.length - 1] = ring[0];
  return ring;
};

const geometryOf = (shape: OutlineShape): RegionGeometry => ({ type: 'MultiPolygon', coordinates: shape.map((rings) => rings.map(ringOf)) });

export const decodeOutline = (file: OutlineFile): PlaceOutline => ({
  near: file.near,
  geometry: geometryOf(file.polygons),
  ...(file.counted ? { counted: geometryOf(file.counted) } : {}),
  ...(file.away ? { away: geometryOf(file.away) } : {}),
});
