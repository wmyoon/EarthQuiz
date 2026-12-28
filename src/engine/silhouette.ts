// Silhouette: name the outline in up to six guesses. Each wrong guess shows how far it is (km between the
// two places' label points, which lie inside each place), which way the mystery place lies from the guess (an
// arrow and a compass word: "Japan 1,200 km ↗" reads "it is 1,200 km north-east of Japan"; WM, 13 Dec 2026,
// reversing 8 Dec 2026)
// and a proximity percentage.
// Scoring: 10 marks for a first-guess solve, then 9, 7, 6, 4 and 3 (scoreByGuesses in scoring.ts).
//
// Fairer rules, for the World only (WM, 21 Dec 2026; China's provinces are too few and too close together for
// them): the clue shows the distance rounded (lib/measure.ts, roughDistanceText) and the engine keeps the exact
// one; proximity falls off as 100·e^(−km/2,000), from the rounded distance, and is never 100 for a wrong guess;
// an outline left unsolved after all six guesses scores NEAR_MISS_SCORE if one of them bordered it; a round has
// no two places that border each other, and no "dot" outline for a new player (buildSilhouetteRound).
import { haversineDistanceKm, outlinePolygons } from '../lib/geo';
import { mulberry32 } from '../lib/random';
import { equalsAlias, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord, Point, RegionGeometry } from '../types';
import { hashString } from './daily';
import { buildRoundQuestions, RepetitionWeight } from './picker';
import { scoreByGuesses } from './scoring';

export const MAX_GUESSES = 6;

/** World: the distance at which proximity has fallen to 37% (1/e), 100·e^(−km/scale). */
const PROXIMITY_SCALE_KM = 2_000;
/** China, as it has been: proximity falls in a straight line to 0% at the scope's diagonal. */
const CHINA_ZERO_KM = 6_508;
/** The most a wrong guess can show: 100 is the answer's alone (Saint Martin for Sint Maarten showed 100). */
const PROXIMITY_WRONG_MAX = 99;

/** The World's clue distance is shown to this step (lib/measure.ts; miles are worked out from the rounded km). */
export const CLUE_STEP_KM = 100;
/**
 * The distance a clue goes by: the nearest 100 km, and the middle of "under 100 km" below that. The proximity is
 * worked out from this, not from the exact distance, or its figure would give away what the rounding hides
 * (near the answer one point of proximity is about 20 km).
 */
export const clueKm = (km: number): number => (km < CLUE_STEP_KM ? CLUE_STEP_KM / 2 : Math.round(km / CLUE_STEP_KM) * CLUE_STEP_KM);

/** Proximity for a wrong guess this far away, 0–99. */
export const proximityFor = (scope: GeoScope, km: number): number =>
  Math.min(
    PROXIMITY_WRONG_MAX,
    scope === 'world'
      ? Math.round(100 * Math.exp(-clueKm(km) / PROXIMITY_SCALE_KM))
      : Math.max(0, Math.round((1 - km / CHINA_ZERO_KM) * 100)),
  );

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
  /** Exact, between label points. The clue shows it rounded (roughDistanceText). */
  distanceKm: number;
  /** 0–100; 100 only for the answer. */
  proximity: number;
  arrow: string;
  direction: string;
  /** The guess shares a land border with the answer: the clue says "borders" in place of the distance. */
  borders: boolean;
};

/**
 * `bordering`: the ids of the places that border `target` (borderingIds), the same ones the screen outlines beside
 * it. Left out, no guess is said to border it.
 */
export const evaluateSilhouetteGuess = (
  scope: GeoScope,
  target: GeoUnitRecord,
  guess: GeoUnitRecord,
  bordering?: ReadonlySet<string>,
): GuessFeedback => {
  if (guess.id === target.id) {
    return { unit: guess, correct: true, distanceKm: 0, proximity: 100, arrow: '✓', direction: 'here', borders: false };
  }
  // Label points, not `centroid`: the World data stores the capital there (Gate 2, R3-5).
  const distanceKm = haversineDistanceKm(guess.labelPoint, target.labelPoint);
  // From the guess to the mystery place: the arrow shows which way to go (WM, 13 Dec 2026).
  const sector = Math.round(bearingDeg(guess.labelPoint, target.labelPoint) / 45) % 8;
  return {
    unit: guess,
    correct: false,
    distanceKm,
    proximity: proximityFor(scope, distanceKm),
    arrow: ARROWS[sector],
    direction: COMPASS[sector],
    borders: Boolean(bordering?.has(guess.id)),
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

/** An outline left unsolved after every guess, one of which bordered it: 1 mark, and no medal. */
export const NEAR_MISS_SCORE = 500;

/**
 * `borderedOne`: a guess at this outline bordered the answer. It counts only when every guess was used: giving up
 * scores 0, and a solve scores by its guesses whatever came before.
 */
export const silhouetteScore = (guessesUsed: number, solved: boolean, borderedOne = false): number =>
  !solved && borderedOne && guessesUsed >= MAX_GUESSES ? NEAR_MISS_SCORE : scoreByGuesses(guessesUsed, solved);

// --- Levels (WM, 24 Dec 2026) --------------------------------------------------------------------------
// How a round's outlines lie: with north at the top, or each turned by a random amount. Only the picture turns, with any
// neighbours drawn in it: the clues' arrows are directions on a world map at both levels, and so are the rules.

export type OutlineLevel = 'upright' | 'rotated';
export const OUTLINE_LEVELS: OutlineLevel[] = ['upright', 'rotated'];
/**
 * The two in the player's words: Normal and Hard (WM, 28 Dec 2026; they were Upright and Rotated, by what they ask,
 * which is now each one's line). The codes are as they were.
 */
export const OUTLINE_LEVEL_LABEL: Record<OutlineLevel, string> = { upright: 'Normal', rotated: 'Hard' };
export const OUTLINE_LEVEL_LINE: Record<OutlineLevel, string> = { upright: 'North is at the top.', rotated: 'Rotated by a random amount.' };

/** The least an outline is turned, either way (degrees): any less, and it could pass for one that wasn't. */
export const LEAST_TURN = 45;

/**
 * How far a Rotated round turns this place's outline: whole degrees clockwise, from -180 to 180. It follows from the
 * round and the place, so the outline lies the same after a reload and in another tab, and nothing more is saved.
 */
export const outlineTurn = (runId: string, unitId: string): number => {
  const turn = LEAST_TURN + Math.floor(mulberry32(hashString(`${runId}:${unitId}`))() * (361 - 2 * LEAST_TURN));
  return turn > 180 ? turn - 360 : turn;
};

// --- Neighbour clues (Phase 3e′) ----------------------------------------------------------------------
// A wrong guess that shares a land border with the answer is drawn beside the mystery shape, as an outline
// only, never named there; its clue says that it borders. A wrong guess that doesn't border it adds nothing, and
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
  // Neighbours of the shape the player sees: a place shown only in part (mainland Norway, the European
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

// --- Fair rounds (World only, 21 Dec 2026) ----------------------------------------------------------------
// A round has no two places that border each other: guessing one for the other would outline a later answer
// (20% of World rounds had such a pair). And the outlines that are little more than dots wait until the player
// has answered some others.

/**
 * The places a guess of which borders `target`. `near`: its accurate outline's list, when that has come (the
 * screen draws those). Without it: what landNeighbours gives if the place has a shape (China, or the World from
 * its maps), else its land links in the facts file.
 */
export const borderingIds = (
  target: GeoUnitRecord,
  units: GeoUnitRecord[],
  links: NeighbourLink[],
  near?: readonly string[] | null,
): Set<string> => {
  if (near) {
    const inQuiz = new Set(units.map((u) => u.id));
    return new Set(near.filter((id) => inQuiz.has(id) && id !== target.id));
  }
  if (target.geometry.coordinates.length > 0) return new Set(landNeighbours(target, links, units).map((n) => n.unit.id));
  const inQuiz = new Set(units.map((u) => u.id));
  return new Set(links.filter((l) => l.kind === 'land' && !l.id.startsWith('ctx:') && inQuiz.has(l.id) && l.id !== target.id).map((l) => l.id));
};

export type BorderGraph = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * Which places border which, both ways round (France's overseas land makes it a neighbour of Suriname, though
 * Suriname isn't outlined beside mainland France: for a round the pair counts either way).
 */
export const borderGraph = (units: GeoUnitRecord[], facts: { units: Array<{ id: string; neighbours: NeighbourLink[] }> }): BorderGraph => {
  const linksOf = new Map(facts.units.map((f) => [f.id, f.neighbours]));
  const graph = new Map<string, Set<string>>(units.map((u) => [u.id, new Set<string>()]));
  for (const unit of units) {
    for (const id of borderingIds(unit, units, linksOf.get(unit.id) ?? [])) {
      graph.get(unit.id)!.add(id);
      graph.get(id)?.add(unit.id);
    }
  }
  return graph;
};

/**
 * World outlines whose drawn land is under 2% of the picture (scripts/tests/silhouette.test.ts works it out from
 * the outlines and fails if this list is out of date): scattered islands that read as dots.
 */
export const DOT_OUTLINES: ReadonlySet<string> = new Set([
  'ASM', 'BHS', 'CYM', 'FJI', 'FSM', 'MDV', 'MHL', 'MNP', 'PLW', 'PYF', 'STP', 'SYC', 'TON', 'TUV', 'VUT',
]);
/** The dot outlines wait until the player has answered this many different outlines in the scope: three rounds. */
export const DOTS_AFTER = 15;

/**
 * The outlines held back from this player's rounds. From the keys of their repetition cards (`scope:place:outline`,
 * one for each outline answered in any game): nothing new is stored.
 */
export const heldBackOutlines = (scope: GeoScope, cardKeys: Iterable<string>): ReadonlySet<string> => {
  if (scope !== 'world') return new Set();
  let answered = 0;
  for (const key of cardKeys) if (key.startsWith(`${scope}:`) && key.endsWith(':outline')) answered += 1;
  return answered >= DOTS_AFTER ? new Set() : DOT_OUTLINES;
};

/** What makes a round fair. Without it a round is drawn as before. */
export type FairRound = { borders: BorderGraph; heldBack: ReadonlySet<string> };

const touches = (graph: BorderGraph, a: string, b: string): boolean => Boolean(graph.get(a)?.has(b) || graph.get(b)?.has(a));

/**
 * The places to draw one more outline from, given the others in the round. Each rule gives way, the last named
 * first, rather than leave nothing: not one to `avoid` (the round before), not one held back, not one that
 * borders another in the round.
 */
export const fairPool = (units: GeoUnitRecord[], others: readonly string[], fair: FairRound, avoid: ReadonlySet<string> = new Set()): GeoUnitRecord[] => {
  const free = units.filter((u) => !others.includes(u.id));
  const apart = free.filter((u) => !others.some((id) => touches(fair.borders, id, u.id)));
  const shown = apart.filter((u) => !fair.heldBack.has(u.id));
  const fresh = shown.filter((u) => !avoid.has(u.id));
  return [fresh, shown, apart, free].find((pool) => pool.length > 0) ?? units;
};

/** Each pick of a round has its own seed, this far from the one before. */
const PICK_SEED_STEP = 7907;

/**
 * A Silhouette round: `count` places, drawn one at a time with the picker's weights (buildRoundQuestions, which
 * the other games and the Daily use unchanged), each from the places fairPool leaves. The same seed, places, cards
 * and rules give the same round.
 */
export const buildSilhouetteRound = (
  scope: GeoScope,
  units: GeoUnitRecord[],
  count: number,
  seed: number,
  avoid: ReadonlySet<string>,
  repetition: RepetitionWeight | undefined,
  fair: FairRound,
): GeoUnitRecord[] => {
  const picked: GeoUnitRecord[] = [];
  for (let i = 0; i < count; i += 1) {
    const pool = fairPool(units, picked.map((u) => u.id), fair, avoid);
    const [drawn] = buildRoundQuestions(scope, pool, ['outline'], seed + i * PICK_SEED_STEP, new Set(), {}, repetition);
    picked.push(drawn.unit);
  }
  return picked;
};
