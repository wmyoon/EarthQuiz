import { capitalsOf, cityNamed, otherCitiesOf } from './capitals';
import { closeEnoughToSmallPlace, NEAR_KM } from '../lib/smallPlaces';
import { distanceToGeometryKm, haversineDistanceKm, isPointInsideGeometry } from '../lib/geo';
import {
  applyHint,
  BRONZE_MARK,
  ESTIMATE_SCORING_TEXT,
  estimateRatio,
  HINT_COST,
  knewItLocation,
  MARK_MAX,
  pinEdgesKm,
  ROUND_MAX,
  scoreEstimate,
  scoreName,
  scorePin,
  STRONG_SCORE,
} from './scoring';
import { areaHint, type Measure } from '../lib/measure';
import { equalsAlias, formatCompact, formatNumber, parseHumanNumber, shortEnglishName, similarityScore } from '../lib/strings';
import { GeoScope, GeoUnitRecord, Point, QuestionResult, QuizDimension, RegionGeometry } from '../types';

export const WORLD_QUESTION_ORDER: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area'];
export const CHINA_QUESTION_ORDER: QuizDimension[] = [
  'outline',
  'location',
  'capital',
  'population',
  'area',
  'chineseName',
];

const hasChineseLocalName = (unit: GeoUnitRecord): boolean => Boolean(unit.nameLocal && unit.nameLocal.trim());

export const questionOrderForScope = (scope: GeoScope, units: GeoUnitRecord[]): QuizDimension[] => {
  if (scope !== 'china') {
    return WORLD_QUESTION_ORDER;
  }

  return units.some(hasChineseLocalName) ? CHINA_QUESTION_ORDER : WORLD_QUESTION_ORDER;
};

const scopeEntityLabel = (scope: GeoScope): string => (scope === 'world' ? 'country' : 'province-level division');

export const dimensionLabel = (dimension: QuizDimension): string => {
  if (dimension === 'outline') {
    return 'Outline';
  }

  if (dimension === 'location') {
    return 'Location';
  }

  if (dimension === 'capital') {
    return 'Capital';
  }

  if (dimension === 'population') {
    return 'Population';
  }

  if (dimension === 'chineseName') {
    return 'Chinese name';
  }

  return 'Area';
};

export const questionPrompt = (
  dimension: QuizDimension,
  unit: GeoUnitRecord,
  scope: GeoScope,
): string => {
  if (dimension === 'outline') {
    return `Identify the ${scopeEntityLabel(scope)} from this outline.`;
  }

  if (dimension === 'location') {
    // Not "Tap": with the globe's crosshair (the phone default) a tap does nothing; Drop pin places it.
    return `Drop your pin on ${shortEnglishName(unit.name)}.`;
  }

  if (dimension === 'capital') {
    return `What is the capital of ${shortEnglishName(unit.name)}?`;
  }

  if (dimension === 'population') {
    return `Estimate ${shortEnglishName(unit.name)}'s population (${unit.population.refDate}).`;
  }

  if (dimension === 'chineseName') {
    return 'Which province-level division has this Chinese name?';
  }

  return `Estimate ${shortEnglishName(unit.name)}'s area in km² (${unit.areaKm2.refDate}).`;
};

const magnitudeHint = (value: number, suffix: string): string => {
  if (value <= 0) {
    return `Around 0 ${suffix}.`;
  }

  const exponent = Math.floor(Math.log10(value));
  const lower = 10 ** exponent;
  const upper = 10 ** (exponent + 1);

  return `Order of magnitude: ${formatCompact(lower)} to ${formatCompact(upper)} ${suffix}.`;
};

export const questionHint = (dimension: QuizDimension, unit: GeoUnitRecord, measure: Measure = 'metric'): string => {
  if (dimension === 'outline' || dimension === 'location') {
    return `Region hint: ${unit.regionHint}.`;
  }

  if (dimension === 'capital') {
    return `Starts with “${unit.capitalPrimary[0]}”.`;
  }

  if (dimension === 'population') {
    return magnitudeHint(unit.population.value, 'people');
  }

  if (dimension === 'chineseName') {
    return `Region: ${unit.regionHint}.`;
  }

  return magnitudeHint(...areaHint(unit.areaKm2.value, measure));
};

export const HINT_PENALTY_POINTS = HINT_COST;

/**
 * How far out an estimate was, in the rule's own words: "1.52 times too big." Rounded up to a hundredth, so the
 * figure shown is never inside a line the answer was outside (1.1004 times out is a 9, and reads "1.11 times").
 */
export const timesOut = (guess: number, actual: number): string => {
  const ratio = estimateRatio(guess, actual);
  if (!(ratio > 1.005)) return 'Spot on.';
  const shown = ratio < 10 ? Math.ceil(ratio * 100 - 1e-9) / 100 : ratio < 100 ? Math.ceil(ratio * 10 - 1e-9) / 10 : Math.ceil(ratio - 1e-9);
  return `${ratio < 100 ? shown : formatNumber(shown)} times too ${guess > actual ? 'big' : 'small'}.`;
};

/** The rule under a pin, in the table's terms: the furthest outside the border that still wins a medal. */
export const pinScoringText = (scope: GeoScope): string =>
  `Full marks inside the border. A medal up to ${formatNumber(pinEdgesKm(scope)[MARK_MAX - BRONZE_MARK])} km outside it.`;

/** The right answer, as the feedback and the summary show it. */
const rightAnswer = (dimension: QuizDimension, unit: GeoUnitRecord): string => {
  if (dimension === 'capital') return unit.capitalPrimary;
  if (dimension === 'population') return formatNumber(unit.population.value);
  if (dimension === 'area') return `${formatNumber(unit.areaKm2.value)} km²`;
  return shortEnglishName(unit.name);
};

const textResult = (
  dimension: QuizDimension,
  rawScore: number,
  hintUsed: boolean,
  guessLabel: string,
  answerLabel: string,
  feedback: string,
  isCorrect: boolean,
  detail?: string,
): QuestionResult => ({
  dimension,
  rawScore,
  finalScore: applyHint(rawScore, hintUsed),
  hintUsed,
  isCorrect,
  guessLabel,
  answerLabel,
  feedback,
  detail,
});

/** A skipped question, of any kind: no points, nothing said, and the right answer shown (WM, 15 Dec 2026). */
export const skippedResult = (dimension: QuizDimension, unit: GeoUnitRecord, hintUsed: boolean): QuestionResult =>
  textResult(dimension, 0, hintUsed, '', rightAnswer(dimension, unit), 'Skipped.', false);

// Registry identifiers such as "CN-BJ", "CHN002" or "HKG001" are not answers a player would give.
// (Plain ISO-3 codes like "USA" or "GBR" stay accepted.)
const CODE_LIKE = /^[A-Z]{2}-[A-Z]{2}$|^[A-Z]{3}\d{3}$/;

const acceptedUnitNames = (unit: GeoUnitRecord): string[] => [
  unit.name,
  shortEnglishName(unit.name),
  ...(unit.nameLocal ? [unit.nameLocal] : []),
  ...unit.aliases.filter((alias) => !CODE_LIKE.test(alias.trim())),
  ...(CODE_LIKE.test(unit.code) ? [] : [unit.code]),
];

/** If the guess is exactly another unit's name, say so instead of offering spelling credit. */
const otherUnitNamed = (guess: string, unit: GeoUnitRecord, units?: GeoUnitRecord[]): GeoUnitRecord | null =>
  units?.find((candidate) => candidate.id !== unit.id && equalsAlias(guess, acceptedUnitNames(candidate))) ?? null;

const otherUnitWithCapital = (guess: string, unit: GeoUnitRecord, units?: GeoUnitRecord[]): GeoUnitRecord | null =>
  units?.find((candidate) => candidate.id !== unit.id && equalsAlias(guess, acceptedCapitalNames(candidate))) ?? null;

const acceptedCapitalNames = (unit: GeoUnitRecord): string[] => [
  unit.capitalPrimary,
  ...unit.capitalAliases,
];

/** What to say of a city that is in another place than the one asked about (undefined if it isn't). */
const cityElsewhere = (guess: string, asked: GeoUnitRecord, place: GeoUnitRecord | null | undefined): string | undefined => {
  if (!place || place.id === asked.id) return undefined;
  const city = cityNamed(guess, capitalsOf(place));
  return city === place.capitalPrimary ? `${city} is the capital of ${shortEnglishName(place.name)}.` : `${city ?? guess} is in ${shortEnglishName(place.name)}.`;
};

export const evaluateOutlineTextQuestion = (
  unit: GeoUnitRecord,
  guessText: string,
  hintUsed: boolean,
  allUnits?: GeoUnitRecord[],
): QuestionResult | null => {
  const trimmedGuess = guessText.trim();
  if (!trimmedGuess) {
    return null;
  }

  const options = acceptedUnitNames(unit);
  const isExact = equalsAlias(trimmedGuess, options);
  const confusedWith = isExact ? null : otherUnitNamed(trimmedGuess, unit, allUnits);
  const bestSimilarity = Math.max(...options.map((value) => similarityScore(trimmedGuess, value)));

  const rawScore = scoreName('outline', { exact: isExact, confused: Boolean(confusedWith), similarity: bestSimilarity });

  return textResult(
    'outline',
    rawScore,
    hintUsed,
    trimmedGuess,
    rightAnswer('outline', unit),
    isExact
      ? 'Correct!'
      : confusedWith
        ? `That’s ${shortEnglishName(confusedWith.name)}. This is ${shortEnglishName(unit.name)}.`
        : rawScore > 0
          ? 'Check the spelling.'
          : 'Not a match this time.',
    isExact,
  );
};

export const evaluateTextQuestion = (
  dimension: 'capital' | 'population' | 'area',
  unit: GeoUnitRecord,
  guessText: string,
  hintUsed: boolean,
  allUnits?: GeoUnitRecord[],
): QuestionResult | null => {
  const trimmedGuess = guessText.trim();
  if (!trimmedGuess) {
    return null;
  }

  if (dimension === 'capital') {
    const options = acceptedCapitalNames(unit);
    const isExact = equalsAlias(trimmedGuess, options);
    const confusedWith = isExact ? null : otherUnitWithCapital(trimmedGuess, unit, allUnits);
    // A famous city that is no capital: from the list, so right or wrong, and its spelling (Suzhou, Fuzhou) is no near miss.
    const famousIn = isExact || confusedWith ? undefined : allUnits?.find((candidate) => cityNamed(trimmedGuess, otherCitiesOf(candidate)));
    const bestSimilarity = famousIn ? 0 : Math.max(...options.map((value) => similarityScore(trimmedGuess, value)));

    const rawScore = scoreName('capital', { exact: isExact, confused: Boolean(confusedWith), similarity: bestSimilarity });

    return textResult(
      'capital',
      rawScore,
      hintUsed,
      trimmedGuess,
      // Where two cities are right, the one picked.
      (isExact && cityNamed(trimmedGuess, capitalsOf(unit))) || rightAnswer('capital', unit),
      isExact ? 'Correct!' : (cityElsewhere(trimmedGuess, unit, confusedWith ?? famousIn) ?? (rawScore > 0 ? 'Check the spelling.' : 'Not the capital.')),
      isExact,
    );
  }

  const parsed = parseHumanNumber(trimmedGuess);
  if (parsed === null || parsed <= 0) {
    return null;
  }

  if (dimension === 'population') {
    const actual = unit.population.value;
    const rawScore = scoreEstimate(parsed, actual);

    return textResult(
      'population',
      rawScore,
      hintUsed,
      formatNumber(parsed),
      rightAnswer('population', unit),
      timesOut(parsed, actual),
      rawScore >= STRONG_SCORE,
      ESTIMATE_SCORING_TEXT,
    );
  }

  const actual = unit.areaKm2.value;
  const rawScore = scoreEstimate(parsed, actual);

  return textResult(
    'area',
    rawScore,
    hintUsed,
    // To a hundredth when it's small, so one typed in square miles reads back as it was typed (lib/measure.ts).
    `${parsed < 100 ? Number(parsed.toFixed(2)) : formatNumber(parsed)} km²`,
    rightAnswer('area', unit),
    timesOut(parsed, actual),
    rawScore >= STRONG_SCORE,
    ESTIMATE_SCORING_TEXT,
  );
};

/**
 * The place a point falls in. Its box is checked first, so a tap tests the shape of only the few places whose
 * box it is in (audit P-06, 13 Dec 2026). A box wider than half the globe (a shape across ±180°) isn't used to
 * rule out longitudes.
 */
export const unitAtPoint = <T extends { geometry: RegionGeometry }>(point: Point, units: readonly T[]): T | null =>
  units.find((candidate) => {
    const [w, s, e, n] = bboxOf(candidate.geometry);
    if (point.lat < s || point.lat > n) return false;
    if (e - w <= 180 && !inLngRange(point.lng, w, e)) return false;
    return isPointInsideGeometry(point, candidate.geometry);
  }) ?? null;

const bboxCache = new WeakMap<object, [number, number, number, number]>();
/** [west, south, east, north] of a shape, cached (a quick filter before exact distances). */
const bboxOf = (geometry: RegionGeometry): [number, number, number, number] => {
  const cached = bboxCache.get(geometry);
  if (cached) return cached;
  let w = 180, s = 90, e = -180, n = -90;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  for (const ring of polys.flat()) {
    for (const [lng, lat] of ring) {
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    }
  }
  const box: [number, number, number, number] = [w, s, e, n];
  bboxCache.set(geometry, box);
  return box;
};

/** Whether a longitude falls in [west, east], also one turn of the globe either way (a tap across ±180°: audit C-01). */
const inLngRange = (lng: number, west: number, east: number): boolean =>
  [lng, lng + 360, lng - 360].some((x) => x >= west && x <= east);

/** The nearest shape within `toleranceKm` of a point (bbox prefilter, then exact distance). */
const nearestWithin = <T,>(
  point: Point,
  items: Array<{ geometry: RegionGeometry; value: T }>,
  toleranceKm = CLICK_TOLERANCE_KM,
): { value: T; km: number } | null => {
  let best: { value: T; km: number } | null = null;
  const padLat = toleranceKm / 111 + 0.01;
  const padLng = padLat / Math.max(0.05, Math.cos((point.lat * Math.PI) / 180));
  for (const item of items) {
    const [w, s, e, n] = bboxOf(item.geometry);
    if (point.lat < s - padLat || point.lat > n + padLat || !inLngRange(point.lng, w - padLng, e + padLng)) continue;
    const km = distanceToGeometryKm(point, item.geometry);
    if (km <= toleranceKm && (!best || km < best.km)) best = { value: item.value, km };
  }
  return best;
};

/** How close to a coast a click in the sea still counts for that place, in the click-to-find modes. */
export const CLICK_TOLERANCE_KM = 30;

/**
 * The place a click on a map means: the place under it, else the nearest place whose coast is within
 * CLICK_TOLERANCE_KM. A small island is mostly its drawn outline at map scale, and a click on that
 * outline must not count as "the sea" (Gate 2, R6-2). Only the unit tests use it now: Characters has resolveClick. Scored
 * modes that measure distance (Classic, Pinpoint) keep the strict border.
 */
export const unitNearPoint = (point: Point, units: GeoUnitRecord[], toleranceKm = CLICK_TOLERANCE_KM): GeoUnitRecord | null => {
  const inside = unitAtPoint(point, units);
  if (inside) return inside;
  let best: GeoUnitRecord | null = null;
  let bestKm = toleranceKm;
  // ~1° of latitude is 111 km; longitude degrees shrink towards the poles, so pad generously.
  const padLat = toleranceKm / 111 + 0.01;
  const padLng = padLat / Math.max(0.05, Math.cos((point.lat * Math.PI) / 180));
  for (const unit of units) {
    const [w, s, e, n] = bboxOf(unit.geometry);
    if (point.lat < s - padLat || point.lat > n + padLat || !inLngRange(point.lng, w - padLng, e + padLng)) continue;
    const km = distanceToGeometryKm(point, unit.geometry);
    if (km <= bestKm) {
      best = unit;
      bestKm = km;
    }
  }
  return best;
};

export const evaluateLocationQuestion = (
  unit: GeoUnitRecord,
  guess: Point | null,
  hintUsed: boolean,
  context?: {
    scope: GeoScope;
    units: GeoUnitRecord[];
    contextLand?: Array<{ name: string; geometry: GeoUnitRecord['geometry'] }>;
  },
): QuestionResult | null => {
  if (!guess) {
    return null;
  }

  const onLand = isPointInsideGeometry(guess, unit.geometry);
  const distanceToBoundaryKm = distanceToGeometryKm(guess, unit.geometry);
  // A small place (the Maldives, Monaco): a pin within NEAR_KM of its real coast is on it (smallPlaces.ts).
  const nearSmall = !onLand && Number.isFinite(distanceToBoundaryKm) && closeEnoughToSmallPlace(unit, distanceToBoundaryKm);
  const insideBoundary = onLand || nearSmall;
  const distanceToCentroidKm = haversineDistanceKm(guess, unit.centroid);
  const scoredDistanceKm = Number.isFinite(distanceToBoundaryKm) ? distanceToBoundaryKm : distanceToCentroidKm;

  // The table's distances are the World's unless the question is on the map of China.
  const scope: GeoScope = context?.scope ?? 'world';
  const rawScore = scorePin(scoredDistanceKm, insideBoundary, scope);
  const knewIt = knewItLocation(scoredDistanceKm, insideBoundary, scope);

  const tapped = insideBoundary ? unit : context ? unitAtPoint(guess, context.units) : null;
  // Context land (disputed or non-quizzable territory) is never named: "Turkish Republic of Northern
  // Cyprus" or "Falkland Islands" in feedback would take a side (Gate 1, F4).
  const inContextLand = !tapped && Boolean(context?.contextLand?.some((land) => isPointInsideGeometry(guess, land.geometry)));
  const tappedName = tapped?.name ?? null;
  const guessLabel = nearSmall
    ? `${formatNumber(Math.max(1, Math.round(scoredDistanceKm)))} km off the coast of ${shortEnglishName(unit.name)}`
    : insideBoundary
    ? `Inside ${shortEnglishName(unit.name)}`
    : tappedName
      ? `${shortEnglishName(tappedName)}, ${formatNumber(Math.round(scoredDistanceKm))} km from the border`
      : inContextLand
        ? `An area outside this quiz, ${formatNumber(Math.round(scoredDistanceKm))} km from the border`
      : `${formatNumber(Math.round(scoredDistanceKm))} km from the border${context?.scope === 'world' ? ' (in the sea)' : ''}`;

  return textResult(
    'location',
    rawScore,
    hintUsed,
    guessLabel,
    rightAnswer('location', unit),
    nearSmall
      ? `Bullseye: right by its islands (within ${NEAR_KM} km counts for small places).`
      : insideBoundary
      ? 'Bullseye: your pin is inside the boundary.'
      : `${formatNumber(Math.max(1, Math.round(scoredDistanceKm)))} km outside the border.`,
    knewIt,
    insideBoundary ? undefined : pinScoringText(scope),
  );
};

export const evaluateChineseNameChoiceQuestion = (
  unit: GeoUnitRecord,
  guess: GeoUnitRecord | null,
  hintUsed: boolean,
): QuestionResult | null => {
  if (!guess) {
    return null;
  }

  const isCorrect = guess.id === unit.id;
  const rawScore = isCorrect ? ROUND_MAX : 0;

  return textResult(
    'chineseName',
    rawScore,
    hintUsed,
    shortEnglishName(guess.name),
    rightAnswer('chineseName', unit),
    isCorrect ? 'Correct!' : 'Not this one.',
    isCorrect,
    undefined,
  );
};

/**
 * For the beta's totals (beta/answers.ts): the other place an answer named, pointed at or picked, and whether an
 * estimate was too high or too low. Nothing for an answer that is about no other place of the quiz.
 */
export const answerDetail = (
  dimension: QuizDimension,
  unit: GeoUnitRecord,
  given: { text: string; point: Point | null; pickedId: string | null },
  units: GeoUnitRecord[],
): { picked?: string; way?: 'over' | 'under' } => {
  const text = given.text.trim();
  if (dimension === 'population' || dimension === 'area') {
    const guess = text ? parseHumanNumber(text) : null;
    const actual = dimension === 'population' ? unit.population.value : unit.areaKm2.value;
    return guess === null || !(guess > 0) || guess === actual ? {} : { way: guess > actual ? 'over' : 'under' };
  }
  const other =
    dimension === 'location'
      ? given.point && !isPointInsideGeometry(given.point, unit.geometry)
        ? unitAtPoint(given.point, units)
        : null
      : given.pickedId && (dimension === 'chineseName' || dimension === 'outline')
        ? units.find((candidate) => candidate.id === given.pickedId)
        : !text
          ? null
          : dimension === 'outline'
            ? otherUnitNamed(text, unit, units)
            : (otherUnitWithCapital(text, unit, units) ?? units.find((candidate) => cityNamed(text, otherCitiesOf(candidate))));
  return other && other.id !== unit.id ? { picked: other.id } : {};
};

export type ClickResolution =
  | { kind: 'place'; unit: GeoUnitRecord }
  | { kind: 'context' }
  | { kind: 'sea'; near: GeoUnitRecord | null };

/**
 * What a click on a click-to-find map (Sprint, Characters) landed on, in this order (Gate 2, R7-1/2):
 * 1. inside a quiz place, any of them (even one not asked in this round: Andorra stays Andorra);
 * 2. inside context land: never named, never scored (neutrality);
 * 3. the sea: then the coast tolerance applies, among `candidates` only (the places this round asks),
 *    so a click on a small island's drawn outline counts for it.
 */
export const resolveClick = (
  point: Point,
  allUnits: GeoUnitRecord[],
  contextGeometries: RegionGeometry[],
  candidates: GeoUnitRecord[],
): ClickResolution => {
  const unit = unitAtPoint(point, allUnits);
  if (unit) return { kind: 'place', unit };
  if (contextGeometries.some((g) => isPointInsideGeometry(point, g))) return { kind: 'context' };
  // The coast tolerance credits a place only when it is the nearest land of any kind: sea off Gibraltar,
  // Gaza or Monaco is not Spain, Israel or France (Gate 2, R8-1/2).
  const nearestUnit = nearestWithin(point, allUnits.map((u) => ({ geometry: u.geometry, value: u as GeoUnitRecord | null })));
  const nearestContext = nearestWithin(point, contextGeometries.map((g) => ({ geometry: g, value: null as GeoUnitRecord | null })));
  const nearest = nearestUnit && (!nearestContext || nearestUnit.km <= nearestContext.km) ? nearestUnit.value : null;
  return { kind: 'sea', near: nearest && candidates.some((c) => c.id === nearest.id) ? nearest : null };
};

/** The place a resolved click counts as (null: context land, or open sea). */
export const clickedPlace = (r: ClickResolution): GeoUnitRecord | null => (r.kind === 'place' ? r.unit : r.kind === 'sea' ? r.near : null);
