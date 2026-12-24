// The dial an estimate is answered on (the Daily plan, package 7): its scale, its stops and the rules a hand is read
// by. Copied from the working page WM tuned by hand on an iPhone (22 Dec 2026), settings and all: they are not to be
// re-derived. Nothing here touches the page; ui/Dial.tsx draws it.

/** What is measured: a population, or an area in the player's own unit. */
export type DialKind = 'population' | 'area' | 'areaMiles';
/**
 * 0: the main stops. 1: the finer ones too, for a slow hand. 2: every figure of two digits, for a hand that rests.
 * 3: every figure of three digits, for a hand that goes on resting.
 */
export type DialLevel = 0 | 1 | 2 | 3;

// Four kinds of stop. Ten main ones to each power of ten, for a quick hand. Thirty finer ones, for a slow hand.
// Every figure of two digits (7.7 million, 67 million), for a hand that rests: 90 to each power of ten. And every
// figure of three digits (14.3 million, 78.9 thousand km²), for a hand that goes on resting: 900 to each.
//
// The figures of two digits were added on 23 Dec 2026 (WM: 7.7 million was very hard to set). From 4 upward the finer
// stops are 0.5 apart, and the next step down was a hundredth: 7.5 to 7.7 was twenty steps, 200 px of slow travel.
const MAIN = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
const FINE = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2, 2.5, 2.8, 3, 3.2, 3.5, 3.8, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5];

/** Where each scale starts (a power of ten) and how many main stops it has. Every place in the game is inside. */
const RANGES: Record<DialKind, { from: number; mains: number }> = {
  population: { from: 3, mains: 64 }, // 1 thousand to 2 billion
  area: { from: 0, mains: 74 }, // 1 km² to 20 million km²
  areaMiles: { from: -1, mains: 80 }, // 0.1 sq mi (Monaco is 0.8) to 8 million sq mi
};

// The hand. Speeds are in px a second.
/** Under this for a moment, the finer stops come in. */
export const SLOW = 80;
/** Over this, the main stops only. */
export const FAST = 340;
/** ms: the moment. */
export const DWELL = 140;
/** ms: a hand that has kept within STRAY px for this long is resting, and the exact steps come in (WM: about a second). */
export const REST = 1000;
/** px: a finger held for a second drifts a little, and that is still resting. */
export const STRAY = 8;
/** px inside 120 ms: a hand that moves off like this has left the exact steps. A twitch has not. */
export const LEAVE = 24;
/** ms: a hand that goes on resting this long with the figures of two digits in gets those of three. */
export const REST_AGAIN = 1500;
/** px of travel to one step of a hand that rests: a figure of two digits, or one of three once those are in. */
export const EXACT = 10;
/** Every tenth stop is a figure of two digits (7.5, 7.6): the stops are the figures of three. */
export const TENTH = 10;
/** px to a main stop, closed up. */
export const PITCH = 16;
/** How far the scale opens for a slow hand. */
export const OPEN = 4;
/** px a second: let go faster than this and it runs on. */
export const FLING = 260;

export type DialScale = {
  kind: DialKind;
  /** The main stops' figures, in order. */
  main: number[];
  /** Every stop: each figure of three digits, in order. */
  stops: number[];
  /** Each stop's three digits, 100 to 999. */
  lead: number[];
  /** Where each stop sits, counted in main stops: 12.5 is half way from main stop 12 to main stop 13. */
  at: number[];
  /** Each main stop, as one of all the stops. */
  mainStop: number[];
  /** The finer stops, as some of all the stops. */
  fineStop: number[];
};

const figure = (lead: number, power: number): number => Number((lead * 10 ** power).toPrecision(3));
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Where a figure sits on the scale, counted in main stops. */
export const placeOf = (main: number[], value: number): number => {
  if (value <= main[0]) return 0;
  for (let i = 0; i + 1 < main.length; i += 1) {
    if (value < main[i + 1]) return i + Math.log(value / main[i]) / Math.log(main[i + 1] / main[i]);
  }
  return main.length - 1;
};

const build = (kind: DialKind): DialScale => {
  const { from, mains } = RANGES[kind];
  const main = Array.from({ length: mains }, (_, k) => figure(MAIN[k % 10], from + Math.floor(k / 10)));
  const top = main[mains - 1];
  const stops: number[] = [];
  const lead: number[] = [];
  for (let power = from; figure(1, power) <= top; power += 1) {
    for (let n = 100; n <= 999 && figure(n / 100, power) <= top; n += 1) {
      stops.push(figure(n / 100, power));
      lead.push(n);
    }
  }
  const stopOf = (leading: number, power: number): number => (power - from) * 900 + Math.round(leading * 100) - 100;
  const fineStop: number[] = [];
  for (let power = from; figure(1, power) <= top; power += 1) {
    for (const leading of FINE) if (figure(leading, power) <= top) fineStop.push(stopOf(leading, power));
  }
  return {
    kind,
    main,
    stops,
    lead,
    at: stops.map((value) => placeOf(main, value)),
    mainStop: main.map((_, k) => stopOf(MAIN[k % 10], from + Math.floor(k / 10))),
    fineStop,
  };
};

const built = new Map<DialKind, DialScale>();
export const dialScale = (kind: DialKind): DialScale => {
  let scale = built.get(kind);
  if (!scale) {
    scale = build(kind);
    built.set(kind, scale);
  }
  return scale;
};

/** Where the dial stands before it is touched: the middle of its scale. */
export const startStop = (scale: DialScale): number => scale.mainStop[Math.floor(scale.main.length / 2)];

/** The main stop nearest a place on the scale. */
export const mainNear = (scale: DialScale, place: number): number => scale.mainStop[clamp(Math.round(place), 0, scale.main.length - 1)];

/** The finer stop nearest a place on the scale. */
export const fineNear = (scale: DialScale, place: number): number => {
  let best = scale.fineStop[0];
  for (const i of scale.fineStop) if (Math.abs(scale.at[i] - place) < Math.abs(scale.at[best] - place)) best = i;
  return best;
};

/** A spot counts stops of every kind: 12.5 is half way from stop 12 to stop 13. Where a spot sits on the scale. */
export const placeAt = (scale: DialScale, spot: number): number => {
  const i = clamp(Math.floor(spot), 0, scale.stops.length - 2);
  return scale.at[i] + (scale.at[i + 1] - scale.at[i]) * (spot - i);
};

/** The other way about: the spot at a place on the scale. */
export const spotOf = (scale: DialScale, place: number): number => {
  let low = 0;
  let high = scale.at.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (scale.at[mid] <= place) low = mid;
    else high = mid;
  }
  const span = scale.at[high] - scale.at[low];
  return low + (span > 0 ? clamp((place - scale.at[low]) / span, 0, 1) : 0);
};

/** How many stops to one step at a level: one figure of three digits, or one of two (ten stops). */
const stride = (level: DialLevel): number => (level === 2 ? TENTH : 1);
/** The last stop a level can stand on: the top of the scale is a main stop, so a figure of two digits. */
const lastAt = (scale: DialScale, level: DialLevel): number => Math.floor((scale.stops.length - 1) / stride(level)) * stride(level);

/** px of travel to one stop while a hand rests: EXACT to a step, and a step of two digits is ten stops. */
export const gaugeOf = (level: DialLevel): number => EXACT / stride(level);

/**
 * What a rest brings in. From 2 upward the finer stops leave figures of two digits out (7.5, then 8), so those come
 * first, and the figures of three digits on a second rest. From 1 to 2 the finer stops already are every figure of
 * two digits (1.4, 1.5), so a rest brings the third digit at once, as it always did.
 */
export const restLevel = (scale: DialScale, index: number): 2 | 3 => (scale.lead[index] < 200 ? 3 : 2);

/**
 * The stop the scale is nearest: for a hand that rests, a figure of two digits or of three; a finer one for a slow
 * hand; a main one otherwise.
 */
export const chosenStop = (scale: DialScale, level: DialLevel, place: number, spot: number, index: number): number => {
  // While a hand rests there is a little give: half way between two figures, it does not flicker between them.
  if (level >= 2) {
    const by = stride(level);
    return clamp(Math.abs(spot - index) >= 0.6 * by ? Math.round(spot / by) * by : index, 0, lastAt(scale, level));
  }
  return level === 1 ? fineNear(scale, place) : mainNear(scale, place);
};

/**
 * One step, by − or +, an arrow key or the wheel: to the next figure of three digits or of two while those are in,
 * otherwise to the next finer stop.
 */
export const stepFrom = (scale: DialScale, level: DialLevel, index: number, by: 1 | -1): number => {
  if (level >= 2) {
    // From a figure between two steps (an answer given at three digits, then stepped by two), to the next one that way.
    const size = stride(level);
    return clamp(by > 0 ? Math.floor(index / size) * size + size : Math.ceil(index / size) * size - size, 0, lastAt(scale, level));
  }
  const finer = scale.fineStop;
  let j = 0;
  while (j < finer.length && finer[j] < index) j += 1; // the first finer stop at or above this one
  const to = by > 0 ? (finer[j] === index ? finer[j + 1] : finer[j]) : finer[j - 1];
  return to === undefined ? index : to;
};

/** The next main stop up or down: Page Up and Page Down, and − or + held for a while. */
export const mainFrom = (scale: DialScale, index: number, by: 1 | -1): number => {
  const here = scale.at[index];
  const k = by > 0 ? Math.floor(here + 1e-9) + 1 : Math.ceil(here - 1e-9) - 1;
  return scale.mainStop[clamp(k, 0, scale.main.length - 1)];
};

/** How fast the hand is going. A speeding hand is believed at once; a slowing one, over about a tenth of a second. */
export const sensedVelocity = (velocity: number, dx: number, dt: number): number => {
  const now = (dx / dt) * 1000;
  return velocity + (now - velocity) * (1 - Math.exp(-dt / (Math.abs(now) > Math.abs(velocity) ? 25 : 90)));
};

/**
 * The stops a moving hand gets, by its speed: over FAST the main ones only; under SLOW for DWELL ms, the finer ones
 * too. `slowFor` is how long it has been under SLOW (null: it isn't). The exact steps are left another way: by
 * moving off (leftExact), never by speed alone.
 */
export const levelForSpeed = (level: DialLevel, speed: number, slowFor: number | null): DialLevel => {
  if (level >= 2) return level;
  if (speed > FAST) return 0;
  return level === 0 && speed < SLOW && slowFor !== null && slowFor >= DWELL ? 1 : level;
};

/** A hand that has travelled this far in the last 120 ms has left the exact steps. */
export const leftExact = (travelled: number): boolean => Math.abs(travelled) > LEAVE;

/** Let go at speed: the main stop it runs on to, as far as the speed carries it. */
export const runOnStop = (scale: DialScale, place: number, velocity: number): number =>
  scale.mainStop[clamp(Math.round(place - (velocity * 0.325) / PITCH), 0, scale.main.length - 1)];

/** The stop nearest a figure: where the dial stands for an answer already given. */
export const nearestStop = (scale: DialScale, value: number): number => {
  const place = placeOf(scale.main, value);
  const spot = Math.round(spotOf(scale, place));
  let best = spot;
  for (const i of [spot - 1, spot + 1]) {
    if (i >= 0 && i < scale.stops.length && Math.abs(Math.log(scale.stops[i] / value)) < Math.abs(Math.log(scale.stops[best] / value))) best = i;
  }
  return best;
};

// ---- Words for figures ----
const trim = (n: number, digits: number): string => String(Number(n.toPrecision(digits)));
const sized = (value: number): [size: number, word: string, letter: string] =>
  value >= 1e9 ? [1e9, ' billion', 'B'] : value >= 1e6 ? [1e6, ' million', 'M'] : value >= 1e3 ? [1e3, ' thousand', 'K'] : [1, '', ''];

/** A figure as it is said: 14.3 million, 78.9 thousand, 728. */
export const inWords = (value: number): string => {
  const [size, word] = sized(value);
  return `${trim(value / size, 3)}${word}`;
};
/** Three digits always, the noughts kept: 14.0 million. How a figure reads while the exact steps are in. */
export const toThree = (value: number): string => {
  const [size, word] = sized(value);
  return `${(value / size).toPrecision(3)}${word}`;
};
/** Two digits always: 7.0 million, 77 million, 770 million. How a figure reads while the steps of two digits are in. */
export const toTwo = (value: number): string => {
  const [size, word] = sized(value);
  const n = Number((value / size).toPrecision(2));
  return `${n < 10 ? n.toFixed(1) : String(n)}${word}`;
};
/** A figure under a tick: 14.3M, 78.9K. */
export const inShort = (value: number): string => {
  const [size, , letter] = sized(value);
  return `${trim(value / size, 3)}${letter}`;
};
