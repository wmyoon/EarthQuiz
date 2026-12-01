// Silhouette: name the outline in up to six guesses. Each wrong guess shows how far it is (km between the
// two places' label points, which lie inside each place), which way to go (an arrow and a compass word) and a proximity percentage.
// Scoring: 5,000 for a first-guess solve, −800 per extra guess (scoreByGuesses in scoring.ts).
import { haversineDistanceKm } from '../lib/geo';
import { equalsAlias, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord, Point } from '../types';
import { scoreByGuesses } from './scoring';

export const MAX_GUESSES = 6;

/** Distance at which proximity reaches 0%: half the Earth's circumference (World), the scope's diagonal (China). */
const PROXIMITY_ZERO_KM: Record<GeoScope, number> = { world: 20_015, china: 6_508 };

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

/** Initial great-circle bearing from a to b, degrees clockwise from north. */
export const bearingDeg = (a: Point, b: Point): number => {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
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

export const silhouetteScore = (guessesUsed: number, solved: boolean): number => scoreByGuesses(guessesUsed, solved, 'silhouette');
