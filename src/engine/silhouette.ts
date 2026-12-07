// Silhouette: name the outline in up to six guesses. Each wrong guess shows how far it is (km between the
// two places' label points, which lie inside each place), which way to go (an arrow and a compass word) and a proximity percentage.
// Scoring: 5,000 for a first-guess solve, −800 per extra guess (scoreByGuesses in scoring.ts).
import { haversineDistanceKm, isPointInsideGeometry, outlinePolygons } from '../lib/geo';
import { equalsAlias, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord, Point, RegionGeometry } from '../types';
import { scoreByGuesses } from './scoring';

export const MAX_GUESSES = 6;

/** Distance at which proximity reaches 0%: half the Earth's circumference (World), the scope's diagonal (China). */
const PROXIMITY_ZERO_KM: Record<GeoScope, number> = { world: 20_015, china: 6_508 };

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

/**
 * The compass direction from a to b as it looks on a world map, degrees clockwise from north: the
 * constant heading (rhumb line) that leads from a to b, going the shorter way round in longitude.
 * Not the great-circle start heading, which for far places points the "wrong" way on any map (from
 * the UK, New Zealand would be north and Japan north-east; WM, 7 Dec 2026). Here they are south-east
 * and east, and Japan from the USA is west, across the Pacific.
 */
export const bearingDeg = (a: Point, b: Point): number => {
  const rad = Math.PI / 180;
  const dLng = ((((b.lng - a.lng) % 360) + 540) % 360) - 180; // the shorter way round, −180…180
  // Latitudes stretched as on a Mercator map, the one map where a constant heading is a straight line.
  const stretch = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (Math.max(-89.9, Math.min(89.9, lat)) * rad) / 2));
  return ((Math.atan2(dLng * rad, stretch(b.lat) - stretch(a.lat)) / rad) + 360) % 360;
};

export type GuessFeedback = {
  unit: GeoUnitRecord;
  correct: boolean;
  distanceKm: number;
  /** 0–100. */
  proximity: number;
  arrow: string;
  direction: string;
};

export const evaluateSilhouetteGuess = (scope: GeoScope, target: GeoUnitRecord, guess: GeoUnitRecord): GuessFeedback => {
  if (guess.id === target.id) {
    return { unit: guess, correct: true, distanceKm: 0, proximity: 100, arrow: '✓', direction: 'here' };
  }
  // Label points, not `centroid`: the World data stores the capital there (Gate 2, R3-5).
  const distanceKm = haversineDistanceKm(guess.labelPoint, target.labelPoint);
  const sector = Math.round(bearingDeg(guess.labelPoint, target.labelPoint) / 45) % 8;
  return {
    unit: guess,
    correct: false,
    distanceKm,
    proximity: Math.max(0, Math.round((1 - distanceKm / PROXIMITY_ZERO_KM[scope]) * 100)),
    arrow: ARROWS[sector],
    direction: COMPASS[sector],
  };
};

/** The quiz place a typed guess names (name, short name, alias or local name), or null. */
export const findPlace = (text: string, units: GeoUnitRecord[]): GeoUnitRecord | null => {
  const guess = text.trim();
  if (!guess) return null;
  return (
    units.find((unit) =>
      equalsAlias(guess, [unit.name, shortEnglishName(unit.name), ...(unit.nameLocal ? [unit.nameLocal] : []), ...unit.aliases]),
    ) ?? null
  );
};

export const silhouetteScore = (guessesUsed: number, solved: boolean): number => scoreByGuesses(guessesUsed, solved);

// --- Neighbour clues (Phase 3e′) ----------------------------------------------------------------------
// Each wrong guess reveals one more place around the mystery shape, as an outline only: never named,
// in the picture or in the page. Land neighbours come first, the shortest shared border first (the long
// borders give most away, so they come last); an island, or a place whose land neighbours have all been
// shown, gets the nearest places instead. Context land (disputed, or not in the quiz) is never revealed.

export type NeighbourLink = { id: string; kind: string; borderKm?: number };

export type NeighbourClue = {
  unit: GeoUnitRecord;
  /** Shares a land border, or is near across the sea (or by a bridge or tunnel). */
  relation: 'border' | 'sea';
  /** e.g. "Neighbour 2: to the north-east, about 3 times the size, shares a border". */
  text: string;
};

/** Revealed after the first wrong guess, one more after each: five at most (six guesses). */
export const MAX_NEIGHBOUR_CLUES = MAX_GUESSES - 1;

const sizePhrase = (ratio: number): string => {
  const round = (v: number): string => String(v < 10 ? Math.round(v) : Math.round(v / 10) * 10);
  if (ratio >= 1.5) return `about ${round(ratio)} times the size`;
  if (ratio <= 1 / 1.5) return `about 1/${round(1 / ratio)} the size`;
  return 'about the same size';
};

/**
 * The places to reveal around `target`, in order. `links` are the target's edges from the facts file;
 * `units` are the quiz's places (anything else, context land included, can't be revealed).
 */
/** True if the point lies inside the shape's outer boundary, holes included (an enclave sits in a hole). */
const surrounds = (geometry: RegionGeometry, point: Point): boolean => {
  const outer: RegionGeometry =
    geometry.type === 'Polygon'
      ? { type: 'Polygon', coordinates: [(geometry.coordinates as number[][][])[0]] }
      : { type: 'MultiPolygon', coordinates: (geometry.coordinates as number[][][][]).map((polygon) => [polygon[0]]) };
  return isPointInsideGeometry(point, outer);
};

export const neighbourOrder = (target: GeoUnitRecord, links: NeighbourLink[], units: GeoUnitRecord[]): NeighbourClue[] => {
  const byId = new Map(units.map((u) => [u.id, u]));
  // Neighbours of the shape the player sees: a place shown by its outline frame (the European
  // Netherlands, mainland France) gets the neighbours of that part, not of overseas parts far off the
  // picture (WM, 7 Dec 2026: the Netherlands' "nearby" places were St Kitts, Curaçao and Sint Maarten).
  // The outline drawn also leaves out far-off specks (the Caribbean Netherlands): the same parts here.
  const full = target.geometry.type === 'Polygon' ? 1 : target.geometry.coordinates.length;
  const shownPolygons = outlinePolygons(target.outlineGeometry ?? target.geometry);
  const partial = Boolean(target.outlineGeometry) || shownPolygons.length < full;
  const seen: RegionGeometry = { type: 'MultiPolygon', coordinates: shownPolygons };
  const seenSample = partial ? sampleVertices(seen, 400, true) : [];
  const land = links
    .filter((l) => l.kind === 'land' && !l.id.startsWith('ctx:') && byId.has(l.id) && l.id !== target.id)
    .filter((l) => !partial || gapKm(seenSample, sampleVertices(byId.get(l.id)!.geometry, 400)) <= OUTLINE_BORDER_KM)
    .sort((a, b) => (a.borderKm ?? 0) - (b.borderKm ?? 0) || a.id.localeCompare(b.id))
    .map((l) => byId.get(l.id)!);
  const taken = new Set([target.id, ...land.map((u) => u.id)]);
  const nearest = nearestPlaces(
    seen,
    units.filter((u) => !taken.has(u.id)),
    Math.max(0, MAX_NEIGHBOUR_CLUES - land.length),
  );
  return [...land.slice(0, MAX_NEIGHBOUR_CLUES), ...nearest].map((unit, index) => {
    const relation = index < land.length ? 'border' : 'sea';
    // A neighbour that surrounds the place (Italy around San Marino, South Africa around Lesotho) has no
    // one direction: its label point can lie anywhere (Gate 3, R3-5).
    const where =
      relation === 'border' && surrounds(unit.geometry, target.labelPoint)
        ? 'all around'
        : `to the ${COMPASS[Math.round(bearingDeg(target.labelPoint, nearPart(unit, target.labelPoint)) / 45) % 8]}`;
    const size = sizePhrase(unit.areaKm2.value / Math.max(1, target.areaKm2.value));
    return {
      unit,
      relation,
      text: `Neighbour ${index + 1}: ${where}, ${size}, ${relation === 'border' ? 'shares a border' : 'nearby, no shared border'}`,
    };
  });
};

/**
 * Where a neighbour is, seen from the place: the middle of its part nearest the place, so the direction
 * points at what is near (Martinique, south of Dominica), not at a far mainland (Paris). A one-part
 * neighbour, or one whose nearest part is its largest, keeps its label point.
 */
const nearPart = (unit: GeoUnitRecord, from: Point): Point => {
  const g = unit.geometry;
  if (g.type === 'Polygon' || g.coordinates.length < 2) return unit.labelPoint;
  const polygons = g.coordinates as number[][][][];
  let best = { index: 0, km: Infinity };
  polygons.forEach((polygon, index) => {
    const ring = polygon[0];
    const step = Math.max(1, Math.ceil(ring.length / 60));
    for (let i = 0; i < ring.length; i += step) {
      const km = haversineDistanceKm(from, { lng: ring[i][0], lat: ring[i][1] });
      if (km < best.km) best = { index, km };
    }
  });
  const largest = polygons.reduce((top, polygon, index) => (polygon[0].length > polygons[top][0].length ? index : top), 0);
  if (best.index === largest) return unit.labelPoint;
  const ring = polygons[best.index][0];
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return { lng: (Math.min(...lngs) + Math.max(...lngs)) / 2, lat: (Math.min(...lats) + Math.max(...lats)) / 2 };
};

/** A land neighbour counts for an outline frame if it comes this close to the part shown (vertices are sampled, so not 0). */
const OUTLINE_BORDER_KM = 150;

/** Up to `limit` vertices spread evenly over a shape's rings. */
const sampleVertices = (g: RegionGeometry, limit: number, holes = false): Point[] => {
  const polygons = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
  // Holes too when testing a border: an enclave (Lesotho) touches only its surrounder's hole.
  const all = polygons.flatMap((polygon) => (holes ? polygon.flat() : polygon[0]));
  const step = Math.max(1, Math.ceil(all.length / limit));
  const out: Point[] = [];
  for (let i = 0; i < all.length; i += step) out.push({ lng: all[i][0], lat: all[i][1] });
  return out;
};

const gapKm = (a: Point[], b: Point[]): number => {
  let best = Infinity;
  for (const p of a) for (const q of b) best = Math.min(best, haversineDistanceKm(p, q));
  return best;
};

/**
 * The places closest to `target`, coast to coast (not centre to centre: Japan's nearest are Russia and
 * the Koreas, not Guam). A coarse pass over every place, then a finer one over the closest few.
 */
const nearestPlaces = (target: RegionGeometry, candidates: GeoUnitRecord[], limit: number): GeoUnitRecord[] => {
  if (limit <= 0) return [];
  const coarseTarget = sampleVertices(target, 60);
  const shortlist = candidates
    .map((u) => ({ u, km: gapKm(coarseTarget, sampleVertices(u.geometry, 60)) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit + 8);
  const fineTarget = sampleVertices(target, 400);
  return shortlist
    .map(({ u }) => ({ u, km: gapKm(fineTarget, sampleVertices(u.geometry, 400)) }))
    .sort((a, b) => a.km - b.km || a.u.id.localeCompare(b.u.id))
    .slice(0, limit)
    .map((x) => x.u);
};

/** The clues showing after `wrongGuesses` wrong guesses. */
export const revealedNeighbours = (order: NeighbourClue[], wrongGuesses: number): NeighbourClue[] =>
  order.slice(0, Math.max(0, Math.min(wrongGuesses, MAX_NEIGHBOUR_CLUES)));
