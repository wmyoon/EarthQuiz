// The Daily for beta testers: the start token when question 1 can be answered, each answer as given (so the
// server can re-score it), and sending it (beta/send.ts says when). Players who haven't joined send nothing (see activeBeta).
import { ANSWER_TEXT_MAX, type DailyAnswer, type DailyPostRequest, type DailyPostResponse, type Scope } from '../api/contract';
import { api, isApiError } from '../api/client';
import { registryDataVersion } from '../lib/registry';
import { DailyRecord, hasNewerStore, loadDaily, loadDailyProgress, rememberDailyStart, saveDailyPost } from '../store/progress';
import type { Point, QuizDimension } from '../types';
import { activeBeta } from './state';

const HOUR_MS = 3_600_000;
const utcDayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The server takes today's Daily (UTC), and yesterday's for an hour after midnight. */
export const postableDay = (day: string, now = Date.now()): boolean => day === utcDayOf(now) || day === utcDayOf(now - HOUR_MS);

/** When a day's Daily closes on the server, in milliseconds: an hour after its last midnight (UTC). */
export const dayClosed = (day: string): number => Date.parse(`${day}T00:00:00Z`) + 25 * HOUR_MS;

/** What the player put in for a question, in whichever way it is answered. */
export type GivenAnswer = { text: string; number: number | null; point: Point | null; pickedId: string | null };
/** A skipped question. */
export const NOTHING_GIVEN: GivenAnswer = { text: '', number: null, point: null, pickedId: null };

/** One answer as the player gave it, before any scoring (api/contract.ts DailyAnswer). Pure. */
export const rawAnswer = (
  dimension: QuizDimension,
  given: GivenAnswer,
  hintUsed: boolean,
  seconds: number,
): DailyAnswer => {
  const input: DailyAnswer['input'] = {};
  const text = given.text.trim().slice(0, ANSWER_TEXT_MAX);
  if (dimension === 'location') {
    if (given.point) input.point = [given.point.lng, given.point.lat];
  } else if (dimension === 'population' || dimension === 'area') {
    // The text as typed (the server scores it as the game does) and the number read from it.
    if (text) input.text = text;
    if (given.number !== null) input.number = given.number;
  } else if ((dimension === 'chineseName' || dimension === 'outline') && given.pickedId) {
    input.pickedId = given.pickedId; // picked from options (the Chinese name, or the outline's picker)
  } else if (dimension !== 'chineseName' && text) {
    input.text = text;
  }
  return { dimension, input, hintUsed, seconds: Math.max(0, Math.round(seconds * 10) / 10) };
};

const started = new Set<string>();

/**
 * Tells the server the Daily has begun, once per scope and day: when question 1 can be answered, for a joined
 * tester, today's Daily only. A start id already stored (a reload) is reused; a failure is ignored (the post
 * counts without one: there is no time limit, WM, 22 Dec 2026). The server keeps it as a record of a Daily begun,
 * and to refuse one finished in under ten seconds.
 */
export const startDaily = (scope: Scope, day: string): void => {
  const beta = activeBeta();
  const key = `${scope}:${day}`;
  if (!beta || started.has(key) || !postableDay(day)) return;
  if (loadDailyProgress(scope, day)?.startId || loadDaily(scope, day)?.startId) return;
  started.add(key);
  api
    .dailyStart(beta.key, scope, day)
    .then((start) => {
      if (start && typeof start.startId === 'string') rememberDailyStart(scope, day, start.startId);
    })
    .catch(() => {
      // Offline or refused: no start id. Forgotten, so coming back to question 1 (a resume) asks again (audit C-13,
      // 13 Dec 2026); if no ask succeeds, the post goes without one.
      started.delete(key);
    });
};

/** Whether this finished Daily can be sent. */
export const canPost = (record: DailyRecord | null): boolean =>
  // Not from a page whose progress was saved by a newer version (COR-1): it can't see whether this Daily was
  // already played, and saves nothing (U3, 14 Dec 2026).
  Boolean(record && activeBeta() && !hasNewerStore() && postableDay(record.day) && record.answers?.length === record.dimensions.length && record.answers.length > 0);

/** The first result carried by a 409 already_posted answer, or null. */
export const alreadyPosted = (error: unknown): DailyPostResponse | null => {
  if (!isApiError(error) || error.code !== 'already_posted') return null;
  const result = (error.body as { result?: Partial<DailyPostResponse> } | null)?.result;
  return result && typeof result.score === 'number' && typeof result.max === 'number' ? (result as DailyPostResponse) : null;
};

/**
 * What is sent (COR-5, 14 Dec 2026): the data version the Daily was played with (or, for one
 * recorded before that was kept, the one loaded now) and its places, so the server never scores the answers
 * against different ones. Pure.
 */
export const dailyPostBody = (record: DailyRecord, loadedVersion: string | null, startId: string | null): DailyPostRequest => ({
  startId,
  dataVersion: record.dataVersion ?? loadedVersion ?? '',
  unitIds: record.unitIds,
  answers: record.answers ?? [],
});

/** Posts the Daily's answers; the server's answer is kept with the Daily. Throws an ApiError on failure. */
export const postDaily = async (record: DailyRecord): Promise<DailyPostResponse> => {
  const beta = activeBeta();
  if (!beta || !record.answers) throw new Error('Not in the beta');
  const loadedVersion = record.dataVersion ? null : await registryDataVersion(record.scope);
  let result: DailyPostResponse;
  try {
    result = await api.dailyPost(
      beta.key,
      record.scope,
      record.day,
      dailyPostBody(record, loadedVersion, loadDaily(record.scope, record.day)?.startId ?? record.startId ?? null),
    );
  } catch (error) {
    // Posted before (e.g. from another device): the server answers 409 with the first result.
    const first = alreadyPosted(error);
    if (!first) throw error;
    result = first;
  }
  saveDailyPost(record.scope, record.day, result);
  return result;
};
