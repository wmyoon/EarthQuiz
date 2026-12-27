// The day's five places on Home's globe, once today's Daily is played (WM, 23 Dec 2026; board P16). A played Daily
// keeps the ids of the places it asked about and the score of each answer; the facts file says where each place is.
// Each mark has the colour of its answer's medal, as its disc on the scorecard has: gold, silver, bronze, and the
// empty look of an answer that won none. The place in front is named under the globe as its row on the Daily's result
// names it: its mark in its medal's disc, the kind of question, and the place (WM's yes of 23 Dec 2026).
import type { PlaceFacts } from '../data/facts';
import { DAILY_ROUNDS } from '../engine/daily';
import { dimensionLabel } from '../engine/questions';
import { ScoreBand, scoreBand } from '../engine/scoring';
import { shortEnglishName } from '../lib/strings';
import { Point, QuizDimension } from '../types';

/**
 * A place of the day and the band of the answer given about it; and what its row on the result says of it: the
 * answer's exact `score`, the `kind` of question ("Outline"; null for a Daily kept without its kinds) and the place's
 * `name` as the games write it ('' if it isn't known).
 */
export type PlaceMark = Point & { band: ScoreBand; score: number; kind: string | null; name: string };

const RAD = Math.PI / 180;

/** Under the globe once the places are marked. A unit test holds the word to the Daily's number of questions. */
export const PLACES_SAYS = 'Today’s five places, and the medals you won.';

/**
 * Where each of a played Daily's places is, in the order they were asked: the point its name is written at on a map,
 * which is always on its land. A place the facts don't hold is left out.
 */
export const placesOf = (units: ReadonlyArray<Pick<PlaceFacts, 'id' | 'centroid' | 'labelPoint'>>, unitIds: readonly string[]): Point[] => {
  const at = new Map(units.map((unit) => [unit.id, unit.labelPoint ?? unit.centroid]));
  return unitIds.flatMap((id) => {
    const point = at.get(id);
    return point ? [{ lat: point.lat, lng: point.lng }] : [];
  });
};

/**
 * The places to mark for a played Daily, each with its answer's band, or null for none: all of them or nothing, since
 * the line under the globe says five. None for a Daily kept without its places (or with fewer, or one twice, or
 * without a score for each), and none if the facts no longer hold one of them. `dimensions`: the kind of each
 * question, as the Daily keeps them. `names`: each place's name by its id, as the games have it (lightUnitsFromFacts),
 * which is what the result's rows are written from.
 */
export const marksFor = (
  units: ReadonlyArray<Pick<PlaceFacts, 'id' | 'centroid' | 'labelPoint'>>,
  unitIds: readonly string[],
  scores: readonly number[],
  dimensions: readonly QuizDimension[] = [],
  names: ReadonlyMap<string, string> = new Map(),
): PlaceMark[] | null => {
  if (unitIds.length !== DAILY_ROUNDS || new Set(unitIds).size !== DAILY_ROUNDS || scores.length !== DAILY_ROUNDS) return null;
  const places = placesOf(units, unitIds);
  if (places.length !== DAILY_ROUNDS) return null;
  const kinds = dimensions.length === DAILY_ROUNDS ? dimensions.map(dimensionLabel) : null;
  return places.map((place, i) => ({ ...place, band: scoreBand(scores[i]), score: scores[i], kind: kinds ? kinds[i] : null, name: shortEnglishName(names.get(unitIds[i]) ?? '') }));
};

/**
 * How far round from the middle of the picture a place may be and still count as in view, in degrees. The 3D globe's
 * camera is near it (heroGlobeScene.ts, LIT_ALTITUDE), so it sees 66° round and no further, and squeezes the last of
 * that against the rim: at 50° a mark is already 95% of the way out and under a third as wide as in the middle. (The
 * flat globe drawn first shows a whole half of the Earth, so it may show a mark or two more.)
 */
export const IN_VIEW_DEG = 50;

/** How near the middle of a view a place is: 1 in the middle, 0 at the rim, below 0 on the far side. */
export const nearMiddle = (place: Point, lng: number, lat: number): number =>
  Math.sin(lat * RAD) * Math.sin(place.lat * RAD) + Math.cos(lat * RAD) * Math.cos(place.lat * RAD) * Math.cos((place.lng - lng) * RAD);

/**
 * Where the World's globe faces as it opens once the places are marked: seen from `lat`, the longitude with the most
 * of them in view, and of those the one with them nearest the middle. Five places can be anywhere on Earth, so some
 * days not all of them fit in one view; the globe then turns, as it always does, and brings the rest round. (If none
 * can be in view from that latitude, all of them far to the south, it is the longitude that is nearest to them all.)
 */
export const viewOfPlaces = (places: readonly Point[], lat: number): [number, number] => {
  const least = Math.cos(IN_VIEW_DEG * RAD);
  let best = { lng: 0, count: -1, sum: -Infinity };
  for (let lng = -180; lng < 180; lng += 1) {
    let count = 0;
    let inView = 0;
    let all = 0;
    for (const place of places) {
      const near = nearMiddle(place, lng, lat);
      all += near;
      if (near >= least) {
        count += 1;
        inView += near;
      }
    }
    const sum = count ? inView : all;
    if (count > best.count || (count === best.count && sum > best.sum + 1e-9)) best = { lng, count, sum };
  }
  return [best.lng, lat];
};
