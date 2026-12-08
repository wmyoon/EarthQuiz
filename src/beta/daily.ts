// The Daily for beta testers: the start token when question 1 appears, each answer as given (so the
// server can re-score it), and Post my score. Players who haven't joined send nothing (see activeBeta).
import type { DailyAnswer, DailyPostResponse, Scope } from '../api/contract';
import { api } from '../api/client';
import { registryDataVersion } from '../lib/registry';
import { DailyRecord, loadDaily, loadDailyProgress, rememberDailyStart, saveDailyPost } from '../store/progress';
import type { Point, QuizDimension } from '../types';
import { activeBeta } from './state';

const HOUR_MS = 3_600_000;
const utcDayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The server takes today's Daily (UTC), and yesterday's for an hour after midnight. */
export const postableDay = (day: string, now = Date.now()): boolean => day === utcDayOf(now) || day === utcDayOf(now - HOUR_MS);

/** One answer as the player gave it, before any scoring (api/contract.ts DailyAnswer). Pure. */
export const rawAnswer = (
  dimension: QuizDimension,
  given: { text: string; number: number | null; point: Point | null; pickedId: string | null },
  hintUsed: boolean,
  seconds: number,
): DailyAnswer => {
  const input: DailyAnswer['input'] = {};
  if (dimension === 'location') {
    if (given.point) input.point = [given.point.lng, given.point.lat];
  } else if (dimension === 'population' || dimension === 'area') {
    if (given.number !== null) input.number = given.number;
  } else if (dimension === 'chineseName') {
    if (given.pickedId) input.pickedId = given.pickedId;
  } else {
    input.text = given.text.trim().slice(0, 200);
  }
  return { dimension, input, hintUsed, seconds: Math.max(0, Math.round(seconds * 10) / 10) };
};

const started = new Set<string>();

/**
 * Starts the Daily's clock on the server, once per scope and day: when question 1 appears, for a joined
 * tester, today's Daily only. A start id already stored (a reload) is reused; a failure is ignored (the
 * post is then untimed).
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
      // Offline or refused: no start id, so the post will be untimed.
    });
};

/** Whether Post my score can be offered for this finished Daily. */
export const canPost = (record: DailyRecord | null): boolean =>
  Boolean(record && activeBeta() && postableDay(record.day) && record.answers?.length === record.dimensions.length && record.answers.length > 0);

/** Posts the Daily's answers; the server's answer is kept with the Daily. Throws an ApiError on failure. */
export const postDaily = async (record: DailyRecord): Promise<DailyPostResponse> => {
  const beta = activeBeta();
  if (!beta || !record.answers) throw new Error('Not in the beta');
  const dataVersion = (await registryDataVersion(record.scope)) ?? '';
  const result = await api.dailyPost(beta.key, record.scope, record.day, {
    startId: loadDaily(record.scope, record.day)?.startId ?? record.startId ?? null,
    dataVersion,
    answers: record.answers,
  });
  saveDailyPost(record.scope, record.day, result);
  return result;
};
