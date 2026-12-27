// The key to the medals, in "How scoring works": the marks that win each (WM, 22 Dec 2026: gold from 8, silver from 5,
// bronze from 3). It took the place of "4,000+ great, 2,000+ good, 500+ close".
import type { ReactNode } from 'react';
import { BRONZE_MARK, GOLD_MARK, MARK_MAX, SILVER_MARK } from '../engine/scoring';
import { MedalDisc } from './ScoreChip';

/** "8 to 10", "5 to 7", "3 and 4": the marks from one line up to the next. */
const span = (from: number, to: number): string => (to - from === 1 ? `${from} and ${to}` : `${from} to ${to}`);
export const MEDAL_MARKS = {
  great: span(GOLD_MARK, MARK_MAX),
  good: span(SILVER_MARK, GOLD_MARK - 1),
  close: span(BRONZE_MARK, SILVER_MARK - 1),
  miss: span(0, BRONZE_MARK - 1),
} as const;

/** `children`: something at the end of the line (nothing now: the result's link is in SummaryMedals). */
export const ScoreLegend = ({ children }: { children?: ReactNode }) => (
  <p className="score-legend">
    <span className="score-legend-key">
      <MedalDisc medal="great" /> Gold {MEDAL_MARKS.great}
    </span>{' '}
    <span className="score-legend-key">
      <MedalDisc medal="good" /> Silver {MEDAL_MARKS.good}
    </span>{' '}
    <span className="score-legend-key">
      <MedalDisc medal="close" /> Bronze {MEDAL_MARKS.close}
    </span>
    {children}
  </p>
);
