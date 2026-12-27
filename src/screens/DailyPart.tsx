// The Daily on Results (WM, 23 Dec 2026: version A of the mock-ups): the player's average, large, and every answer so
// far as one bar of medals. It is the app's marquee game, so it opens as the Daily's banner does, under a thick rule.
// Under the figures stand the streak and the calendar of every Daily, which Results passes in (WM, 27 Dec 2026). They
// are there before a first Daily is finished too: any past day can be played.
import type { ReactNode } from 'react';
import type { DailyFacts } from '../engine/dailyHistory';
import { DAILY_ROUNDS } from '../engine/daily';
import { MARK_MAX, MEDAL_WORD } from '../engine/scoring';
import { formatNumber } from '../lib/strings';
import { MedalDisc } from '../ui/ScoreChip';

const MEDALS = ['great', 'good', 'close'] as const;

export const DailyPart = ({ title, facts, children }: { title: string; facts: DailyFacts; children: ReactNode }) => {
  const { average, best, days, medals } = facts;
  return (
    <section className="results-card results-part results-daily" aria-labelledby="results-daily">
      <h2 id="results-daily">{title}</h2>
      {days.length ? (
        <>
          <div className="daily-figures">
            <p className="daily-average">
              <strong>{average}</strong>{' '}
              <span>
                <span className="daily-average-of">out of {DAILY_ROUNDS * MARK_MAX}</span> <span className="daily-average-label">Average score</span>
              </span>
            </p>
            <dl>
              <div>
                <dt>Best</dt>
                <dd>{best?.marks ?? 0}</dd>
              </div>
              <div>
                <dt>Played</dt>
                <dd>{formatNumber(days.length)}</dd>
              </div>
            </dl>
          </div>
          {/* Every answer, by its medal: the empty end is the answers without one. The counts under it say it in words. */}
          <div className="medal-bar" aria-hidden="true">
            {([...MEDALS, 'miss'] as const).map((medal) => (medals[medal] ? <i key={medal} className={medal} style={{ flexGrow: medals[medal] }} /> : null))}
          </div>
          <ul className="medal-counts" aria-label="Medals won">
            {MEDALS.map((medal) => (
              <li key={medal}>
                <MedalDisc medal={medal} /> <strong>{formatNumber(medals[medal])}</strong> {MEDAL_WORD[medal]}
              </li>
            ))}
          </ul>
        </>
      ) : (
        // Wording approved by WM, 27 Dec 2026 (it was Daily History's).
        <p className="meta daily-none">Your average, your medals and your best day show here once you’ve finished a Daily.</p>
      )}
      {children}
    </section>
  );
};
