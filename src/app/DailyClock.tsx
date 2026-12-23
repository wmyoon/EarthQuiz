// The Daily's clock, in the question's heading (WM's usability plan, item 5, 15 Dec 2026): five minutes in all
// and 60 seconds a question decide whether a Daily counts in a league, and neither was on screen. Nothing stops
// when it runs out: the Daily can still be finished. Its own component, so the map never re-renders for it.
import { useEffect, useState } from 'react';
import { loadDailyProgress } from '../store/progress';
import type { SavedRound } from '../store/round';
import type { GeoScope } from '../types';
import { clockFace, digits, spoken, type ClockFace } from './clockFace';

const TICK_MS = 250;

type Props = { scope: GeoScope; day: string; /** The question on screen, and whether it has its answer. */ index: number; answered: boolean };

export const DailyClock = ({ scope, day, index, answered }: Props) => {
  const [face, setFace] = useState<ClockFace | null>(null);
  useEffect(() => {
    // Read from the saved attempt, which every tab shares; once App has saved this question with its time, which
    // runs from when it can be answered (an outline or the globe may still be on its way).
    let round: SavedRound | null = null;
    const timed = (saved: SavedRound | null): boolean => Boolean(saved && saved.clockFrom !== undefined && (answered || (saved.index === index && saved.shownAt !== undefined)));
    const tick = (): void => {
      if (!timed(round)) round = loadDailyProgress(scope, day);
      const next = clockFace(round, Date.now());
      setFace((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next));
    };
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [scope, day, index, answered]);

  if (!face) return null;
  return (
    // Read on demand, not announced every second.
    <span className={`daily-clock ${face.kind}`} role="timer" aria-label={spoken(face)}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <circle cx="8" cy="8" r="6.5" />
        <path d="M8 4.5V8l2.5 1.5" />
      </svg>
      {face.kind === 'over' ? 'Over time' : `${face.kind === 'question' ? 'Question ' : ''}${digits(face.seconds)}`}
    </span>
  );
};
