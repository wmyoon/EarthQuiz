// A finished Daily's Share: its text, its two buttons, and what they say once pressed.
import { useState } from 'react';
import { recordShare } from '../beta/records';
import { dailyNumber, utcDay } from '../engine/daily';
import { dailySeconds } from '../engine/dailyResult';
import { shareText } from '../engine/share';
import { DailyRecord, loadResultsData } from '../store/progress';
import { GeoScope } from '../types';

type Finished = { scope: GeoScope; day: string; record: DailyRecord; streak: number };

/** The text for this result. The streak is the one the Daily was finished into: its text has it on the day it was
 * finished (that is the day after its own, for one begun before midnight and finished after), and none when an older
 * result is opened again, or for a past Daily played today: neither is what the streak is for. */
export const dailyShareText = ({ scope, day, record, streak }: Finished, { streakDays, today, page }: { streakDays: string[]; today: string; page: string }): string =>
  shareText({
    scope,
    day,
    number: dailyNumber(day),
    scores: record.scores,
    streak: utcDay(new Date(record.completedAt)) === today && streakDays.includes(day) ? streak : 0,
    seconds: dailySeconds(record),
    url: `${page}#/daily/${scope}/${day}`,
  });

export const useDailyShare = (scope: GeoScope, day: string, record: DailyRecord | null, streak: number) => {
  const [status, setStatus] = useState('');
  const text = (): string =>
    record
      ? dailyShareText(
          { scope, day, record, streak },
          { streakDays: loadResultsData().streakDays, today: utcDay(), page: `${window.location.origin}${window.location.pathname}` },
        )
      : '';
  const copy = async (): Promise<void> => {
    recordShare();
    try {
      await navigator.clipboard.writeText(text());
      setStatus('Copied. Paste it anywhere: it gives nothing away.');
    } catch {
      setStatus('Couldn’t copy it for you: select the text above and copy it.');
    }
  };
  const share = async (): Promise<void> => {
    recordShare();
    try {
      await navigator.share({ text: text() });
      setStatus('');
    } catch {
      // Cancelled or unsupported: nothing to report.
    }
  };
  return { text, status, copy, share };
};
