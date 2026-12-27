// A question seen and left unanswered is replaced when the player comes back (WM, 20 Dec 2026): after a reload or
// Save and leave, or after the page was hidden for AWAY_MS or more. So leaving can't be used to look an answer up.
// Answered questions and their scores stay. What replaces it in each game is here; a place dropped this way doesn't
// come back in the same round. Not the Daily (the same five for everyone); Size Off and Capital Flight draw anew in
// their own engines, and Quick Pick counts the question as time's up (screens/Choice.tsx).
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, UnitProgress } from '../types';
import { abbreviationFor, characterPlaceIds, CharacterLevel } from './characters';
import { asksInChinese, chineseAsk, pinpointPool, RegionId, Tier } from './pinpoint';
import { buildChoiceOptionIds, buildRoundQuestions, capitalIsInName, RepetitionWeight, RoundQuestion } from './picker';
import type { FairRound } from './silhouette';
import { dueItems, StoredCard } from './srs';

/** The page hidden this long (another app, another tab, the screen locked) counts as having been away. */
export const AWAY_MS = 3000;

/** Places to replace one with: none already in the round, and none dropped from it while any others are left. */
const replacements = <T extends { id: string }>(units: readonly T[], inRound: ReadonlySet<string>, dropped: readonly string[]): T[] => {
  const outside = units.filter((unit) => !inRound.has(unit.id));
  const fresh = outside.filter((unit) => !dropped.includes(unit.id));
  return fresh.length ? fresh : outside;
};

// --- Classic, Pinpoint and Review ---------------------------------------------------------------------

export type Redeal =
  | { kind: 'swapped'; questions: RoundQuestion[] }
  /** Review: no other card is due, so this one leaves the round (still due) and the next one is shown. */
  | { kind: 'removed'; questions: RoundQuestion[] }
  /** Nothing else to ask (a Pinpoint region with no place to spare, a Review's last card): it counts as skipped. */
  | { kind: 'none' };

export type RedealInput = {
  scope: GeoScope;
  units: GeoUnitRecord[];
  questions: RoundQuestion[];
  /** The question left unanswered. */
  index: number;
  /** Places already dropped from this round. */
  dropped: readonly string[];
  seed: number;
  history?: Record<string, UnitProgress>;
  repetition?: RepetitionWeight;
} & (
  | { mode: 'classic' }
  | { mode: 'pinpoint'; tier: Tier; region: RegionId }
  | { mode: 'review'; cards: Record<string, StoredCard>; now: Date }
);

export const redeal = (input: RedealInput): Redeal => {
  const { scope, units, questions, index, dropped, seed, history = {}, repetition } = input;
  const current = questions[index];
  const inRound = new Set(questions.map((question) => question.unit.id));
  const swapped = (question: RoundQuestion): Redeal => ({ kind: 'swapped', questions: questions.map((old, i) => (i === index ? question : old)) });
  const askable = current.dimension === 'chineseName' ? units.filter((unit) => unit.nameLocal?.trim()) : units;
  /** The four names of a Chinese-name question, drawn as a new round would draw them. */
  const withOptions = (question: RoundQuestion): RoundQuestion =>
    question.dimension === 'chineseName'
      ? { ...question, choiceOptionIds: buildChoiceOptionIds(units.filter((unit) => unit.nameLocal?.trim()), question.unit, mulberry32(seed + 5)) }
      : question;

  if (input.mode === 'review') {
    // Another card that's due, most overdue first.
    const byId = new Map(askable.map((unit) => [unit.id, unit]));
    for (const card of dueItems(input.cards, scope, input.now)) {
      const unit = byId.get(card.unitId);
      if (!unit || inRound.has(unit.id) || dropped.includes(unit.id) || (card.dimension === 'chineseName' && !unit.nameLocal?.trim())) continue;
      return swapped(withOptions({ dimension: card.dimension, unit }));
    }
    return index < questions.length - 1 ? { kind: 'removed', questions: questions.filter((_, i) => i !== index) } : { kind: 'none' };
  }

  // Classic and Pinpoint: another place, the same type of question.
  const pool =
    input.mode === 'pinpoint'
      ? // The round keeps to its setup, however small the region: never a place already dropped.
        pinpointPool(scope, units, input.tier, input.region).filter((unit) => !inRound.has(unit.id) && !dropped.includes(unit.id))
      : replacements(current.dimension === 'capital' ? askable.filter((unit) => !capitalIsInName(unit)) : askable, inRound, dropped);
  if (!pool.length) return { kind: 'none' };
  const [drawn] = buildRoundQuestions(scope, pool, [current.dimension], seed, new Set(), history, repetition);
  if (input.mode === 'pinpoint' && asksInChinese(scope, input.tier)) {
    return swapped({ ...drawn, askedAs: chineseAsk(drawn.unit, input.tier, mulberry32(seed + 137)) });
  }
  return swapped(withOptions(drawn));
};

// --- Silhouette and Characters ------------------------------------------------------------------------
// Their items keep the guesses or taps spent on a question that was replaced (`lost`), so leaving is never a way
// to get them back.

export type OutlineItem = { unitId: string; guesses: string[]; done: boolean; lost?: number };
/** Guesses used on this item, those on the outlines it replaced included. */
export const guessCount = (item: OutlineItem): number => (item.lost ?? 0) + item.guesses.length;

export const replaceOutline = <T extends OutlineItem>(
  scope: GeoScope,
  units: GeoUnitRecord[],
  items: T[],
  index: number,
  dropped: readonly string[],
  seed: number,
  repetition?: RepetitionWeight,
  /** Silhouette's fair rounds (World only): the new outline borders none of the others, and isn't one held back. */
  fair?: FairRound,
): { items: OutlineItem[]; dropped: string[] } => {
  const old = items[index];
  const outside = replacements(units, new Set(items.map((item) => item.unitId)), dropped);
  const others = items.filter((_, i) => i !== index).map((item) => item.unitId);
  const touches = (id: string): boolean => others.some((other) => fair!.borders.get(other)?.has(id) || fair!.borders.get(id)?.has(other));
  // Each rule gives way rather than leave nothing, as in a new round (fairPool in silhouette.ts).
  const apart = fair ? outside.filter((unit) => !touches(unit.id)) : outside;
  const shown = fair ? apart.filter((unit) => !fair.heldBack.has(unit.id)) : apart;
  const pool = shown.length ? shown : apart.length ? apart : outside;
  const [drawn] = buildRoundQuestions(scope, pool, ['outline'], seed, new Set(), {}, repetition);
  const next: OutlineItem = { unitId: drawn.unit.id, guesses: [], done: false, lost: guessCount(old) };
  return { items: items.map((item, i) => (i === index ? next : item)), dropped: [...dropped, old.unitId] };
};

export type CharacterItem = { unitId: string; char?: string; misses: Array<string | null>; found: boolean; lost?: number };
/** Map taps used on this item that missed, those on the questions it replaced included. */
export const missCount = (item: CharacterItem): number => (item.lost ?? 0) + item.misses.length;

export const replaceCharacter = <T extends CharacterItem>(
  units: readonly GeoUnitRecord[],
  level: CharacterLevel,
  items: T[],
  index: number,
  dropped: readonly string[],
  seed: number,
): { items: CharacterItem[]; dropped: string[] } => {
  const old = items[index];
  const rng = mulberry32(seed);
  const ids = characterPlaceIds(units, level).map((id) => ({ id }));
  const pool = replacements(ids, new Set(items.map((item) => item.unitId)), dropped);
  const unitId = pool[Math.floor(rng() * pool.length)].id;
  const names = level === 'advanced' ? abbreviationFor(unitId)!.names : null;
  const next: CharacterItem = {
    unitId,
    ...(names ? { char: names[Math.floor(rng() * names.length)].char } : {}),
    misses: [],
    found: false,
    lost: missCount(old),
  };
  return { items: items.map((item, i) => (i === index ? next : item)), dropped: [...dropped, old.unitId] };
};
