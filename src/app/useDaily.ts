// The Daily's clock: a re-render at 00:00 UTC (and on focus) so its intro stays current, the rollover
// to the new Daily at midnight, and the note said after it.
import { useEffect, useState } from 'react';
import { msUntilNextDaily, utcDay } from '../engine/daily';
import type { GeoScope } from '../types';
import { ROLLOVER_FLAG } from './roundHelpers';

/** Re-renders the screen at 00:00 UTC and on focus (Daily only). */
export const useDailyClock = (isDaily: boolean): void => {
  const [, setClockTick] = useState(0);
  useEffect(() => {
    if (!isDaily) return undefined;
    const bump = (): void => setClockTick((value) => value + 1);
    const id = window.setTimeout(bump, msUntilNextDaily() + 1000);
    window.addEventListener('focus', bump);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('focus', bump);
    };
  });
};

/**
 * A Daily screen opened as today's and not started rolls over to the new Daily at 00:00 UTC, as Home
 * does (Gate 1, N14). Started or finished ones stay: a started one still counts until it is finished.
 * `waiting`: this screen is that intro (opened as today's, not started, not played). Returns the note
 * said to screen readers after arriving here by the rollover.
 */
export const useDailyRollover = (isDaily: boolean, waiting: boolean, day: string, scope: GeoScope): string => {
  useEffect(() => {
    if (isDaily && waiting && utcDay() !== day) {
      // Replace, not push: Back shouldn't return to yesterday's intro (P2-c). The new screen takes focus
      // and announces itself (P2-a).
      try {
        sessionStorage.setItem(ROLLOVER_FLAG, '1');
      } catch {
        // focus just won't move
      }
      window.location.replace(`#/daily/${scope}/${utcDay()}`);
    }
  });

  // Arrived here by the midnight rollover: focus the heading and say what happened.
  const [rolloverNote, setRolloverNote] = useState('');
  useEffect(() => {
    try {
      if (isDaily && sessionStorage.getItem(ROLLOVER_FLAG)) {
        sessionStorage.removeItem(ROLLOVER_FLAG);
        setRolloverNote('A new Daily has started.');
        window.requestAnimationFrame(() => document.querySelector<HTMLElement>('.quiz-card h2')?.focus());
      }
    } catch {
      // storage unavailable
    }
  }, [isDaily]);
  return rolloverNote;
};
