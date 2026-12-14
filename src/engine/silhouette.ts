// Silhouette: name the outline in up to six guesses. Each wrong guess shows how far it is (km between the
// two places' label points, which lie inside each place), which way the mystery place lies from the guess (an
// arrow and a compass word: "Japan 1,200 km ↗" reads "it is 1,200 km north-east of Japan"; WM, 13 Dec 2026,
// reversing 8 Dec 2026)
// and a proximity percentage.
// Scoring: 5,000 for a first-guess solve, −800 per extra guess (scoreByGuesses in scoring.ts).
import { haversineDistanceKm, outlinePolygons } from '../lib/geo';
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
  // From the guess to the mystery place: the arrow shows which way to go (WM, 13 Dec 2026).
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
// A wrong guess that shares a land border with the answer is drawn beside the mystery shape, as an outline
// only: never named, and with no words about it. A wrong guess that doesn't border it adds nothing, and
// no place is ever shown that the player didn't guess (WM, 9 Dec 2026: guessing South Korea for South
// Africa had revealed Zimbabwe). Islands have no land neighbours, so no guess outlines anything beside
// them. Context land (disputed, or not in the quiz) is never shown.

export type NeighbourLink = { id: string; kind: string; borderKm?: number };

export type NeighbourClue = {
  unit: GeoUnitRecord;
  /** Shares a land border with the answer (the only kind of clue). */
  relation: 'border';
};

/**
 * Every quiz place that shares a land border with `target`, shortest border first. `links` are the target's
 * edges from the facts file; `units` are the quiz's places (anything else, context land included, can't be
 * shown).
 */
export const landNeighbours = (target: GeoUnitRecord, links: NeighbourLink[], units: GeoUnitRecord[]): NeighbourClue[] => {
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
    .filter((l) => !partial || comesWithin(seenSample, sampleVertices(byId.get(l.id)!.geometry, 400), OUTLINE_BORDER_KM))
    .sort((a, b) => (a.borderKm ?? 0) - (b.borderKm ?? 0) || a.id.localeCompare(b.id))
    .map((l) => byId.get(l.id)!);
  return land.map((unit) => ({ unit, relation: 'border' }));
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

/**
 * Whether any vertex of `a` comes within `km` of any vertex of `b`. Stops at the first such pair, and skips a
 * vertex of `a` whose latitude alone is too far from all of `b` (audit P-03, 13 Dec 2026: comparing every pair
 * took 383 ms for Russia on a laptop, more on a phone, as the round began).
 */
const comesWithin = (a: Point[], b: Point[], km: number): boolean => {
  if (!a.length || !b.length) return false;
  const latPad = km / 111 + 0.01;
  let south = Infinity;
  let north = -Infinity;
  for (const q of b) {
    if (q.lat < south) south = q.lat;
    if (q.lat > north) north = q.lat;
  }
  for (const p of a) {
    if (p.lat < south - latPad || p.lat > north + latPad) continue;
    for (const q of b) if (Math.abs(p.lat - q.lat) <= latPad && haversineDistanceKm(p, q) <= km) return true;
  }
  return false;
};

/** The outlines to show: the guesses (in the order made) that are among the answer's land neighbours. */
export const guessedNeighbours = (neighbours: NeighbourClue[], guesses: string[]): NeighbourClue[] => {
  const byId = new Map(neighbours.map((n) => [n.unit.id, n]));
  return [...new Set(guesses)].map((id) => byId.get(id)).filter((n): n is NeighbourClue => Boolean(n));
};
