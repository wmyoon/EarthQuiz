// The list of days the Daily has already asked (src/engine/dailyRecord.json): how it is added to. Run by
// scripts/build-daily-record.ts, which explains when; also used directly by the tests.
import type { Scope } from '../src/api/contract.ts';
import { DAILY_EPOCH, dailyDays, writeAsked, type DailyRecord } from '../src/engine/daily.ts';
import { drawInputs, drawPool } from '../src/engine/dailyDraw.ts';
import { shiftDay } from '../src/lib/days.ts';
import type { GeoUnitRecord } from '../src/types.ts';

/** Days ahead listed with the live data: long enough for phones to take a new copy. */
export const WEEK_TO_COME = 7;

export const RECORD_SCOPES: readonly Scope[] = ['world', 'china'];
export const RECORD_PATH = 'src/engine/dailyRecord.json';

export const emptyRecord = (): DailyRecord => ({ from: DAILY_EPOCH, inputs: '', days: [] });

export const lastDayOf = (list: DailyRecord): string | null => (list.days.length > 0 ? shiftDay(list.from, list.days.length - 1) : null);

/**
 * The list for one map, added to. `live`: the list and the places' data of the live site. `now`: this folder's
 * data. `through`: the last day to list.
 */
export const extendRecord = (
  scope: Scope,
  live: { list: DailyRecord; units: readonly GeoUnitRecord[] },
  now: { list: DailyRecord; units: readonly GeoUnitRecord[] },
  through: string,
): { list: DailyRecord; added: number; dataChanged: boolean } => {
  const inputsLive = drawInputs(drawPool(scope, live.units));
  const inputsNow = drawInputs(drawPool(scope, now.units));
  if (live.list.days.length > 0 && live.list.inputs !== inputsLive) {
    throw new Error(`${scope}: the live list was made with other data (${live.list.inputs}) than the live site has (${inputsLive}). Nothing written.`);
  }
  // A day this folder already lists is kept in the list, so never fewer than it has.
  const liveLast = lastDayOf(live.list);
  const nowLast = lastDayOf(now.list);
  const last = [through, liveLast, nowLast].filter((day): day is string => Boolean(day)).sort().pop()!;
  const all = dailyDays(scope, live.units, last, live.list);
  const from = live.list.days.length > 0 ? live.list.from : all.from;
  const offset = Math.round((Date.parse(from) - Date.parse(all.from)) / 86_400_000);
  // The chain may hold later days from an earlier call: the list ends at `last`.
  const days = all.days.slice(offset, Math.round((Date.parse(last) - Date.parse(all.from)) / 86_400_000) + 1).map(writeAsked);
  // What this folder listed must be what the live data draws: otherwise it was made from something else.
  now.list.days.forEach((line, index) => {
    const at = Math.round((Date.parse(now.list.from) - Date.parse(from)) / 86_400_000) + index;
    if (at >= 0 && days[at] !== line) {
      throw new Error(`${scope}: ${shiftDay(now.list.from, index)} is listed here as "${line}", but the live site draws "${days[at]}". Nothing written.`);
    }
  });
  return { list: { from, inputs: inputsNow, days }, added: days.length - now.list.days.length, dataChanged: inputsLive !== inputsNow };
};

/** The file as it is written: a day a line, so that a change shows as the lines added. */
export const recordText = (lists: Record<Scope, DailyRecord>): string => {
  const one = (scope: Scope): string => {
    const { from, inputs, days } = lists[scope];
    const lines = days.map((day) => `      ${JSON.stringify(day)}`).join(',\n');
    return `  ${JSON.stringify(scope)}: {\n    "from": ${JSON.stringify(from)},\n    "inputs": ${JSON.stringify(inputs)},\n    "days": [${days.length > 0 ? `\n${lines}\n    ` : ''}]\n  }`;
  };
  return `{\n${RECORD_SCOPES.map(one).join(',\n')}\n}\n`;
};
