// Spaced repetition with FSRS (ts-fsrs, MIT): one card per place × question type. Every scored answer
// rates its card from the score (srsRating in scoring.ts), and Review asks the cards that are due.
// Day-based scheduling (no minute-level learning steps): this is a daily game, not a flashcard drill.
import { Card, createEmptyCard, fsrs, Grade, Rating } from 'ts-fsrs';
import { GeoScope, GeoUnitRecord, QuestionResult, QuizDimension } from '../types';
import { buildChoiceOptionIds, RoundQuestion, shuffled } from './picker';
import { srsRating, SrsRating } from './scoring';
import { mulberry32 } from '../lib/random';

const scheduler = fsrs({ enable_short_term: false });

/** A card as stored (dates as ISO strings, so it survives JSON and export/import). */
export type StoredCard = {
  due: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  state: number;
  last_review?: string;
};

export const cardKey = (scope: GeoScope, unitId: string, dimension: QuizDimension): string => `${scope}:${unitId}:${dimension}`;

export const parseCardKey = (key: string): { scope: GeoScope; unitId: string; dimension: QuizDimension } | null => {
  const [scope, unitId, dimension] = key.split(':');
  if ((scope !== 'world' && scope !== 'china') || !unitId || !dimension) return null;
  return { scope, unitId, dimension: dimension as QuizDimension };
};

const toCard = (stored: StoredCard): Card => ({
  ...stored,
  due: new Date(stored.due),
  last_review: stored.last_review ? new Date(stored.last_review) : undefined,
}) as Card;

const fromCard = (card: Card): StoredCard => ({
  due: card.due.toISOString(),
  stability: card.stability,
  difficulty: card.difficulty,
  scheduled_days: card.scheduled_days,
  reps: card.reps,
  lapses: card.lapses,
  learning_steps: card.learning_steps,
  state: card.state,
  last_review: card.last_review ? card.last_review.toISOString() : undefined,
});

const GRADE: Record<SrsRating, Grade> = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

/** Schedules a card after an answer. `knewIt` is the question's isCorrect (exact name, pin within a 9's distance…). */
export const reviewCard = (stored: StoredCard | undefined, result: QuestionResult, now = new Date()): StoredCard => {
  const card = stored ? toCard(stored) : createEmptyCard(now);
  const recalled = srsRating(result.rawScore, result.hintUsed, result.isCorrect);
  // A right pick from four options is recognition, not recall: Good at most, never Easy.
  const rating = result.recognition && recalled === 'easy' ? 'good' : recalled;
  return fromCard(scheduler.next(card, now, GRADE[rating]).card);
};

/** Applies a finished round's answers to the cards (returns a new map). */
export const applyRoundToCards = (
  cards: Record<string, StoredCard>,
  scope: GeoScope,
  questions: Array<{ dimension: QuizDimension; unit: { id: string } }>,
  results: QuestionResult[],
  now = new Date(),
): Record<string, StoredCard> => {
  const next = { ...cards };
  questions.forEach((question, i) => {
    const result = results[i];
    if (!result) return;
    const key = cardKey(scope, question.unit.id, question.dimension);
    next[key] = reviewCard(next[key], result, now);
  });
  return next;
};

export type DueItem = { key: string; unitId: string; dimension: QuizDimension; due: Date };

/** Cards due now in this scope, most overdue first. */
export const dueItems = (cards: Record<string, StoredCard>, scope: GeoScope, now = new Date()): DueItem[] =>
  Object.entries(cards)
    .map(([key, card]) => ({ parsed: parseCardKey(key), key, due: new Date(card.due) }))
    .filter((item): item is { parsed: NonNullable<typeof item.parsed>; key: string; due: Date } => item.parsed !== null && item.parsed.scope === scope && item.due <= now)
    .sort((a, b) => a.due.getTime() - b.due.getTime() || (a.key < b.key ? -1 : 1))
    .map(({ parsed, key, due }) => ({ key, unitId: parsed.unitId, dimension: parsed.dimension, due }));

/** When the next card in this scope falls due (null if there are none). */
export const nextDue = (cards: Record<string, StoredCard>, scope: GeoScope): Date | null => {
  let best: number | null = null;
  for (const [key, card] of Object.entries(cards)) {
    if (parseCardKey(key)?.scope !== scope) continue;
    const t = Date.parse(card.due);
    if (best === null || t < best) best = t;
  }
  return best === null ? null : new Date(best);
};

export const REVIEW_SIZE = 10;

/** Places with at least one card due (a Review asks each place once, whatever its due cards). */
export const duePlaceCount = (cards: Record<string, StoredCard>, scope: GeoScope, now = new Date()): number =>
  new Set(dueItems(cards, scope, now).map((d) => d.unitId)).size;

/**
 * A Review session: up to 10 due items, most overdue first, one per place (the place's most overdue
 * question type), skipping places or types that no longer exist in the data.
 */
export const buildReviewQuestions = (
  scope: GeoScope,
  units: GeoUnitRecord[],
  cards: Record<string, StoredCard>,
  now = new Date(),
  seed = 1,
): RoundQuestion[] => {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const seen = new Set<string>();
  const questions: RoundQuestion[] = [];
  for (const item of dueItems(cards, scope, now)) {
    if (questions.length >= REVIEW_SIZE) break;
    const unit = byId.get(item.unitId);
    if (!unit || seen.has(unit.id)) continue;
    if (item.dimension === 'chineseName' && !unit.nameLocal) continue;
    seen.add(unit.id);
    const question: RoundQuestion = { dimension: item.dimension, unit };
    if (item.dimension === 'chineseName') {
      question.choiceOptionIds = buildChoiceOptionIds(units.filter((u) => u.nameLocal), unit, mulberry32(seed + questions.length));
    }
    questions.push(question);
  }
  // Mix the order a little so the session doesn't run type by type.
  return shuffled(questions, mulberry32(seed));
};

/**
 * Picker weight for a place from its cards: a due card brings it back more often, a well-known one
 * (nothing due for a while) rests. Null for a place with no cards: the picker then uses the older
 * history weighting.
 */
export const unitSrsWeight = (cards: Record<string, StoredCard>, scope: GeoScope, unitId: string, now = new Date()): number | null => {
  const prefix = `${scope}:${unitId}:`;
  let any = false;
  let due = false;
  for (const [key, card] of Object.entries(cards)) {
    if (!key.startsWith(prefix)) continue;
    any = true;
    if (Date.parse(card.due) <= now.getTime()) due = true;
  }
  if (!any) return null; // no cards yet: the picker falls back to the older history weighting
  return due ? 1.8 : 0.4;
};
