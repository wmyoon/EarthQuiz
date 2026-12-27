// The warm-up on Home's globe (approved by WM on 23 Dec 2026): before today's Daily is played, a touch of the World's
// globe begins it. A large country is asked for; the player turns the globe to bring it under a ring in the middle and
// presses Guess. The globe then turns to the country and comes nearer, and the next question follows by itself. It is
// not scored, has no end and keeps nothing: it is there to be played with, and to lead to the Daily.
// Until that first touch nothing says it is there. So once the globe has turned by itself for two seconds, "turn the
// globe" is written under it by hand, with an arrow the way it turns (WM, 27 Dec 2026; screens/TurnPrompt.tsx).
//
// These are its rules, with the settings WM tunes on a phone. Nothing here touches the page: screens/useWarmUp.ts
// keeps the state and the clock, screens/HeroGlobe.tsx turns the globe and says what is under the ring.
import type { GeoUnitRecord, Point } from '../types';

// What is asked.
/** km²: only places larger than this are asked for. A smaller one is hard to hit, and hard to see on the whole globe. */
export const ASK_OVER_KM2 = 300_000;
/** Degrees: a new place is at least this far from the middle of the picture, so it always takes a turn of the globe. */
export const FAR_ENOUGH_DEG = 45;

// The hand. The globe is to be aimed here, so a push stops sooner than on the globe with the day's places marked.
/** What a push does while the warm-up can be played: the fastest it counts for (degrees a second) and how long it runs on (ms). */
export const AIM_PUSH = { most: 300, lasts: 300 } as const;
/** px a second: under this the place under the ring is lit. Faster, the places going by would only flicker. */
export const LIGHT_UNDER = 140;
/** ms: a finger that is down and has not moved for this long is still. */
export const STILL_AFTER_MS = 70;
/** Degrees: left alone, the globe turns on and carries the chosen place with it, still chosen, until it is this far round. */
export const CARRIED_DEG = 78;

// The answer.
/** ms: the globe's turn to the place asked for. */
export const TURN_MS = 800;
/** ms: how long an answer shows once the globe has turned to it. A wrong one has two places to look at. */
export const SHOW_CORRECT_MS = 2000;
export const SHOW_WRONG_MS = 3000;
/** The most the globe comes nearer to show an answer: how many times larger the land is drawn. */
export const NEAREST = 3;
/** ms: how quickly it then goes back to the whole globe, as the next question comes (the time to lose about two thirds of the way). */
export const STEP_BACK_MS = 260;
/** How much of the disc's radius a place takes up when the globe has come near enough to it. */
const FILLS = 0.42;
const EARTH_RADIUS_KM = 6371;

/** A place that can be asked for: where it is, and what the globe turns to, is where its name goes on a map. */
export type Askable = { id: string; name: string; areaKm2: number; at: Point };

/** The places that can be asked for: the large ones, less any of `leaveOut` (today's Daily asks about those). */
export const askable = (units: readonly GeoUnitRecord[], leaveOut: ReadonlySet<string>): Askable[] =>
  units
    .filter((unit) => unit.areaKm2.value > ASK_OVER_KM2 && !leaveOut.has(unit.id))
    .map((unit) => ({ id: unit.id, name: unit.name, areaKm2: unit.areaKm2.value, at: unit.labelPoint ?? unit.centroid }));

const RAD = Math.PI / 180;
/** Degrees round the globe between two places. */
export const degreesApart = (a: Point, b: Point): number => {
  const cos = Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lng - b.lng) * RAD);
  return Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
};

/** A copy in a random order. */
const mixed = <T>(list: readonly T[], random: () => number): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * The next place to ask for, and what is left to ask after it. None comes round again until every one has been asked,
 * and never straight after itself; the first one left that is far enough from the middle of the picture is taken.
 * Null when there is nothing to ask.
 */
export const nextQuestion = (
  left: readonly Askable[],
  places: readonly Askable[],
  middle: Point,
  was: string | null,
  random: () => number = Math.random,
): { target: Askable; left: Askable[] } | null => {
  const queue = left.length ? [...left] : mixed(places.filter((place) => place.id !== was), random);
  if (!queue.length) return null;
  const far = queue.findIndex((place) => degreesApart(place.at, middle) >= FAR_ENOUGH_DEG);
  const [target] = queue.splice(Math.max(0, far), 1);
  return { target, left: queue };
};

/** How many times larger the land is drawn to show this place: up to NEAREST, and never smaller than the whole globe. */
export const nearFor = (areaKm2: number): number => {
  const reach = Math.sqrt(areaKm2 / Math.PI) / EARTH_RADIUS_KM;
  return Math.max(1, Math.min(NEAREST, FILLS / Math.sin(Math.min(1.2, reach))));
};

// How it stands.
export type WarmUp = {
  /** Not begun; a place is asked for; its answer is showing. */
  phase: 'idle' | 'ask' | 'done';
  target: Askable | null;
  /** The place the answer named. */
  picked: string | null;
  /** A hand has been on the globe since this place was asked for. Until then nothing is chosen: a second press on Guess must not answer the next question. */
  armed: boolean;
  /** The place under the ring now (null: sea, or land the games don't ask about). */
  under: string | null;
  /** The place that was under the ring when the globe was left alone: still the one chosen while the globe carries it round. */
  carried: string | null;
  /** The place asked for before this one: its colour stays on the globe until a hand is on it. */
  last: Askable | null;
  /** Answers given, and how many of them were correct. */
  answered: number;
  correct: number;
  /** What the drawn arrow points to, after a correct answer: the Daily first, for that is what the page is for, and Games from then on. */
  arrow: 'play' | 'games' | null;
};

export const NOT_BEGUN: WarmUp = { phase: 'idle', target: null, picked: null, armed: false, under: null, carried: null, last: null, answered: 0, correct: 0, arrow: null };

/** What Guess would answer with: the place the globe carries round, or the one under the ring; null when nothing is chosen. */
export const choiceOf = (now: WarmUp): string | null => (now.phase === 'ask' && now.armed ? (now.carried ?? now.under) : null);

/** A place is asked for. The one before it, if its answer was showing, keeps its colour on the globe. */
export const ask = (now: WarmUp, target: Askable): WarmUp => ({
  ...now,
  phase: 'ask',
  target,
  picked: null,
  armed: false,
  carried: null,
  last: now.phase === 'done' ? now.target : null,
});

/** A hand is on the globe: what is under the ring is chosen afresh, and what was left from the last answer goes. */
export const touch = (now: WarmUp): WarmUp => (now.phase === 'ask' ? { ...now, armed: true, carried: null, last: null, arrow: null } : now);

/** This is now under the ring. */
export const look = (now: WarmUp, under: string | null): WarmUp => (under === now.under ? now : { ...now, under });

/** Left alone, the globe turns by itself again: what it was left on stays chosen. Left on the sea, nothing is. */
export const leave = (now: WarmUp): WarmUp => {
  if (now.phase !== 'ask' || !now.armed || now.carried) return now;
  return now.under ? { ...now, carried: now.under } : { ...now, armed: false };
};

/** The place it carries has gone round out of sight: no longer chosen. */
export const lose = (now: WarmUp): WarmUp => (now.carried ? { ...now, carried: null, armed: false } : now);

/** Guess. Nothing chosen, nothing happens. */
export const guess = (now: WarmUp): WarmUp => {
  const picked = choiceOf(now);
  if (!picked || !now.target) return now;
  const right = picked === now.target.id;
  return {
    ...now,
    phase: 'done',
    picked,
    carried: null,
    last: null,
    answered: now.answered + 1,
    correct: now.correct + (right ? 1 : 0),
    arrow: right ? (now.correct ? 'games' : 'play') : null,
  };
};

/** The answer showing is the place asked for. */
export const isRight = (now: WarmUp): boolean => now.phase === 'done' && now.picked === now.target?.id;

/** What is drawn on the globe: a place in claret (the one asked for), one in gold (the one chosen), and the ring. */
export type Painted = { found: string | null; lit: string | null; ring: boolean };

/** `slow`: the globe is still, or turning slowly enough to see what is under the ring. */
export const painted = (now: WarmUp, slow: boolean): Painted => {
  if (now.phase === 'ask') return { found: now.last?.id ?? null, lit: slow ? choiceOf(now) : null, ring: !now.carried };
  if (now.phase === 'done') return { found: now.target?.id ?? null, lit: isRight(now) ? null : now.picked, ring: false };
  return { found: null, lit: null, ring: false };
};

// Before it is begun.
/** ms: left untouched for this long, the globe has "turn the globe" written under it (two seconds: WM, 27 Dec 2026). */
export const PROMPT_AFTER_MS = 2000;
/**
 * How the globe stands before the warm-up is begun: not ready yet (it is not drawn, or what the warm-up asks from is
 * not read, so a touch would begin nothing); there, and still (the flat globe never turns by itself); turning by
 * itself; or a hand has been on it. The prompt's time is counted from when this last changed, so the moving globe has
 * turned for all of it, and a touch ends it for as long as Home is open.
 */
export type Attract = 'unseen' | 'still' | 'turning' | 'over';
/** How it stands once the globe has said what it is doing. `turns`: it is turning by itself. */
export const attractOn = (was: Attract, turns: boolean): Attract => (was === 'over' ? was : turns ? 'turning' : was === 'unseen' ? 'still' : was);

// The words.
/** What it is, over the headline: in the Daily's own small capitals, and never in its claret. */
export const WARM_UP_SAYS = 'Warm-up · not scored';
/** Under the first question only. */
export const HOW_IT_WORKS = 'Turn the globe to bring it under the ring.';

/** The large places whose names take "the" in a sentence: the Central African Republic, the Republic of the Congo and the United States. */
const THE = new Set(['CAF', 'COG', 'USA']);
export const headline = (now: WarmUp): string => {
  if (!now.target) return '';
  if (now.phase === 'done') return now.target.name;
  return `Find ${THE.has(now.target.id) ? 'the ' : ''}${now.target.name}`;
};

/** The one line under the headline: its words, and the colour on the globe of the place they name. */
export type Line = { text: string; swatch: 'found' | 'lit' | null; strong: boolean };
export const lineOf = (now: WarmUp, nameOf: (id: string) => string): Line => {
  const line = (text: string, swatch: Line['swatch'] = null, strong = false): Line => ({ text, swatch, strong });
  if (now.phase === 'done') return isRight(now) ? line('Correct', null, true) : line(`Your guess: ${nameOf(now.picked!)}`, 'lit');
  if (now.phase !== 'ask') return line('');
  if (!now.answered) return line(HOW_IT_WORKS);
  // The arrow to Games is drawn from where this line is, so the two are never there together.
  return now.last && now.arrow !== 'games' ? line(now.last.name, 'found') : line('');
};
