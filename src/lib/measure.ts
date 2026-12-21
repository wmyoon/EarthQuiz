// Metric or imperial (WM, 16 Dec 2026: a switch in Settings). Everything is scored, kept and sent in kilometres and
// square kilometres, whatever is chosen; these turn a figure, or a line made with one, into what the player reads,
// and what they type back.
import { formatNumber, parseHumanNumber } from './strings';

export type Measure = 'metric' | 'imperial';

const KM2_IN_SQ_MI = 2.589988110336;
const KM_IN_MI = 1.609344;

/** "sq mi" never breaks over two lines. */
export const areaUnit = (measure: Measure): string => (measure === 'imperial' ? 'sq\u00a0mi' : 'km²');
const distanceUnit = (measure: Measure): string => (measure === 'imperial' ? 'mi' : 'km');

const areaIn = (km2: number, measure: Measure): number => (measure === 'imperial' ? km2 / KM2_IN_SQ_MI : km2);

/** An area's number alone: whole, or to a tenth under 10 (Monaco is 0.8 sq mi, not 1). */
export const areaFigure = (km2: number, measure: Measure): string => {
  const value = areaIn(km2, measure);
  return value < 10 ? String(Number(value.toFixed(1))) : formatNumber(value);
};
export const areaText = (km2: number, measure: Measure): string => `${areaFigure(km2, measure)} ${areaUnit(measure)}`;

/** A round limit in a game's rules ("at least 30,000 km²"), kept round: three figures ("11,600 sq mi"). */
export const areaLimit = (km2: number, measure: Measure): string =>
  measure === 'imperial' ? `${formatNumber(Number(areaIn(km2, measure).toPrecision(3)))} ${areaUnit(measure)}` : areaText(km2, measure);

export const distanceText = (km: number, measure: Measure): string =>
  `${formatNumber(Math.round(measure === 'imperial' ? km / KM_IN_MI : km))} ${distanceUnit(measure)}`;

/**
 * A distance for a clue that mustn't give the answer away (Silhouette's World rounds, 21 Dec 2026): to the nearest
 * 100 km, and "under 100 km" below that. With the exact figure one wrong guess named the answer for 99% of places.
 * In miles it is the rounded kilometres again, to the nearest 10 mi (1,300 km: 810 mi; "under 60 mi"), so a player
 * who looks at both learns nothing more.
 */
export const roughDistanceText = (km: number, measure: Measure): string => {
  const STEP_KM = 100;
  const rounded = Math.round(km / STEP_KM) * STEP_KM;
  const shown = (kilometres: number): number => (measure === 'imperial' ? Math.round(kilometres / KM_IN_MI / 10) * 10 : kilometres);
  return km < STEP_KM ? `under ${formatNumber(shown(STEP_KM))} ${distanceUnit(measure)}` : `${formatNumber(shown(rounded))} ${distanceUnit(measure)}`;
};

/** An area for an order-of-magnitude hint: the number in the player's units, and their name. */
export const areaHint = (km2: number, measure: Measure): [value: number, unit: string] => [areaIn(km2, measure), areaUnit(measure)];

const KM = /(?:([\d,]+(?:\.\d+)?)\s)?(km²|km)(?![\p{L}\d])/gu;

/**
 * A line made in km and km² (a question, its feedback, an answer kept from an earlier round) as the player reads it.
 * "Within 155 km" is "Within 96 mi"; a unit with no figure, as in "area in km²", is only renamed. `area` is how its
 * areas are written: areaLimit for a game's rules.
 */
export const inMeasure = (text: string, measure: Measure, area = areaText): string =>
  measure === 'metric'
    ? text
    : text.replace(KM, (_, figure: string | undefined, unit: string) => {
        const square = unit === 'km²';
        if (figure === undefined) return square ? areaUnit(measure) : distanceUnit(measure);
        const value = Number(figure.replace(/,/g, ''));
        return square ? area(value, measure) : distanceText(value, measure);
      });

/** A unit written after the number (a computer's keyboard can): it says what was meant, whichever the player chose. */
const MILES = /\s*(?:sq(?:uare)?\.?\s*mi(?:les?)?|mi(?:les?|²|2|\^2)?)\.?$/i;
const KILOMETRES = /km|平方/i;

/**
 * A typed area as the game scores it and the server checks it: the same number in km². Typed in square miles, "1.2m"
 * becomes "3107985.7324". Anything that isn't a number is left as it is, for the game to say so.
 */
export const typedInKm2 = (text: string, measure: Measure): string => {
  const trimmed = text.trim();
  const saysMiles = MILES.test(trimmed);
  if (!saysMiles && (measure === 'metric' || KILOMETRES.test(trimmed))) return text;
  const typed = parseHumanNumber(trimmed.replace(MILES, ''));
  return typed === null ? text : String(Number((typed * KM2_IN_SQ_MI).toPrecision(12)));
};
