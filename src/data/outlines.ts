// The accurate outlines of the World places, for the screens that draw a place on its own: public/data/outlines/{ID}.json,
// about 1 kB each, and the same files in one, public/data/outlines.json. The maps, the globe and the scoring keep the
// registry's shapes. scripts/build-outlines.py makes them, and scripts/share-island-outlines.mjs then joins two places
// that share an island; their licence is public/data/outlines/LICENSE.txt (ODbL).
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
  /**
   * Where `polygons` has more than the place, so that an island is drawn whole: the part that is the place. The rest is
   * drawn in grey. Cyprus, whose north is on no list (WM, 16 Dec 2026); Sint Maarten and Saint Martin, each with the
   * other (WM, 27 Dec 2026).
   */
  counted?: OutlineShape;
  /**
   * France and Spain only: land that is left out of the picture but borders another place (French Guiana; Ceuta and
   * Melilla), for when this place is drawn beside that one.
   */
  away?: OutlineShape;
};

export type PlaceOutline = {
  near: string[];
  geometry: RegionGeometry;
  counted?: RegionGeometry;
  /** With `counted`: the place's people and area are the whole island's all the same. */
  wholeFigures?: true;
  /** The place as it's drawn beside another, as a clue: its own land (`counted`, or `geometry`), and the land `away` from it. */
  beside: RegionGeometry;
};

/** Cyprus's figures are for all of the island, north and south. The others' are for their own part. */
const WHOLE_ISLAND_FIGURES: ReadonlySet<string> = new Set(['CYP']);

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

const geometryOf = (shape: OutlineShape): RegionGeometry => ({ type: 'MultiPolygon', coordinates: shape.map((rings) => rings.map(ringOf)), settled: true });

export const decodeOutline = (file: OutlineFile): PlaceOutline => {
  const geometry = geometryOf(file.polygons);
  const counted = file.counted ? geometryOf(file.counted) : undefined;
  return {
    near: file.near,
    geometry,
    ...(counted ? { counted } : {}),
    ...(counted && WHOLE_ISLAND_FIGURES.has(file.id) ? { wholeFigures: true as const } : {}),
    beside: file.away ? geometryOf([...(file.counted ?? file.polygons), ...file.away]) : (counted ?? geometry),
  };
};

const address = (file: string): string => `${import.meta.env?.BASE_URL ?? '/'}data/${file}`;
const fetchFile = async <T>(file: string): Promise<T> => {
  const response = await fetch(address(file));
  if (!response.ok) throw new Error(`Could not load ${file}`);
  return (await response.json()) as T;
};
/** A file from the offline copy. On a first visit that is on the device before it is in charge of the page. */
const storedFile = async <T>(file: string): Promise<T> => {
  const response = await caches.match(address(file), { ignoreSearch: true }); // its version is in the address
  if (!response) throw new Error(`No offline copy of ${file}`);
  return (await response.json()) as T;
};

/** How long one file is waited for before the other is asked for too. */
const SLOW_MS = 5000;
/** `first` or, once that has failed or is slow, `second` as well: whichever comes. */
const orElse = <T>(first: Promise<T>, second: () => Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const trySecond = new Promise<void>((go) => {
      const timer = setTimeout(go, SLOW_MS);
      first.then(() => clearTimeout(timer), () => go());
    });
    first.then(resolve, () => undefined);
    trySecond.then(second).then(resolve, () => first.catch(reject));
  });

/** The file with all of them: read once for the page's life, and forgotten if it fails so that the next ask tries again. */
let all: Promise<Record<string, OutlineFile>> | null = null;
let allHere = false;
const loadAll = (): Promise<Record<string, OutlineFile>> => {
  all ??= storedFile<Record<string, OutlineFile>>('outlines.json')
    .catch(() => fetchFile<Record<string, OutlineFile>>('outlines.json'))
    .then(
      (files) => {
        allHere = true;
        return files;
      },
      (error: unknown) => {
        all = null;
        throw error;
      },
    );
  return all;
};
const fromAll = async (id: string): Promise<OutlineFile> => {
  const file = (await loadAll())[id];
  if (!file) throw new Error(`No outline of ${id}`);
  return file;
};

/**
 * A place's own small file or, if that fails or is slow, the same outline from the file with all of them. The offline
 * copy has only the second (vite.config.ts), so once that is on the device it comes first: it needs no connection.
 */
const fetchOutline = (id: string): Promise<OutlineFile> => {
  const own = (): Promise<OutlineFile> => fetchFile(`outlines/${id}.json`);
  return allHere || navigator.serviceWorker?.controller ? orElse(fromAll(id), own) : orElse(own(), () => fromAll(id));
};

const KEEP_AFTER_MS = 5000;
/**
 * For a game that draws outlines and has no maps: a little after its start it loads the file with all of them, so that
 * it can go on if the connection is lost. Not where an offline copy is on its way, which has that file (some apps' own
 * browsers can't have one). Returns what calls it off.
 */
export const keepOutlines = (): (() => void) => {
  const timer = setTimeout(() => {
    void Promise.resolve(navigator.serviceWorker?.getRegistration())
      .catch(() => undefined)
      .then((offlineCopy) => (offlineCopy ? undefined : loadAll()))
      .catch(() => undefined);
  }, KEEP_AFTER_MS);
  return () => clearTimeout(timer);
};

const outlines = new Map<string, PlaceOutline | null>();
const loading = new Map<string, Promise<void>>();
const asked = new Map<string, number>();
const listeners = new Set<() => void>();

/** A World place's outline: undefined until it has been loaded, and null if it couldn't be. */
export const outlineOf = (id: string): PlaceOutline | null | undefined => outlines.get(id);
/** How long ago a World place's outline was first asked for, in ms. */
export const askedFor = (id: string): number => performance.now() - (asked.get(id) ?? performance.now());

/** Loads a World place's outline, once for the page's life. One that couldn't be had is tried again at the next ask. */
export const loadOutline = (id: string): Promise<void> => {
  let pending = loading.get(id);
  if (!asked.has(id)) asked.set(id, performance.now());
  if (!pending) {
    pending = fetchOutline(id)
      .then((file) => void outlines.set(id, decodeOutline(file)))
      .catch(() => {
        outlines.set(id, null);
        loading.delete(id);
      })
      .finally(() => listeners.forEach((listener) => listener()));
    loading.set(id, pending);
  }
  return pending;
};

/** Calls `listener` each time an outline has come, or couldn't be had. Returns what stops it. */
export const watchOutlines = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
