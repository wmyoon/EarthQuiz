import { msUntilNextDaily, utcDay } from '../engine/daily';
import { HINT_PENALTY_POINTS } from '../engine/questions';
import { ROUND_MAX } from '../engine/scoring';
import type { DailyRecord } from '../store/progress';
import type { SavedRound } from '../store/round';
import type { GeoScope } from '../types';
import { SheetButton } from '../ui/Sheet';
import type { Route } from './router';
import { formatScore, hoursMinutes } from './roundHelpers';

type Props = {
  scope: GeoScope;
  /** The Daily's UTC day. */
  day: string;
  /** Set once this Daily has been played (its one attempt is used). */
  record: DailyRecord | null;
  /** Said to screen readers after the midnight rollover. */
  rolloverNote: string;
  /** This Daily's attempt, started and not finished. */
  saved: SavedRound | null;
  onResume: () => void;
  onStart: () => void;
  onNavigate: (route: Route) => void;
};

/** The Daily's intro: today's (or a past) puzzle, one attempt, Play or Resume. */
export const DailyIntro = ({ scope, day, record, rolloverNote, saved, onResume, onStart, onNavigate }: Props) => (
  <>
    <h2 tabIndex={-1}>{record ? 'Already played' : 'Five rounds, one attempt'}</h2>
    <p className="sr-only" role="status">
      {rolloverNote}
    </p>
    <p>
      {day === utcDay()
        ? `The same five questions for everyone today (a new puzzle at 00:00 UTC, in ${hoursMinutes(msUntilNextDaily())}).`
        : saved?.startedDay === day &&
            day === new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
          ? `Yesterday’s Daily, started before midnight UTC: finish it now and it still counts towards your streak.`
          : `A past Daily: the five questions everyone had on ${day}. It doesn’t count towards your streak.`}
    </p>
    <SheetButton label="How scoring works" title="How the Daily is scored">
      <p>
        Up to {formatScore(ROUND_MAX)} points each, {formatScore(ROUND_MAX * 5)} in all. Exact names score full marks and close
        spellings get partial credit. Map pins score full marks inside the border, then less the further away they land.
        Estimates score full marks within ×1.1 and fall smoothly to zero at ×4. A hint costs {formatScore(HINT_PENALTY_POINTS)}.
        Untimed.
      </p>
    </SheetButton>
    <div className="actions-row">
      {saved ? (
        <button type="button" className="button primary" onClick={() => onResume()}>
          Resume (Q{saved.index + 1} of {saved.questions.length})
        </button>
      ) : (
        <>
          <button type="button" className="button primary" onClick={onStart} disabled={Boolean(record)}>
            {day === utcDay() ? 'Play today’s challenge' : 'Play this past Daily'}
          </button>
          {day !== utcDay() ? (
            <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'daily', scope, day: utcDay() })}>
              Go to today’s Daily
            </button>
          ) : null}
        </>
      )}
    </div>
  </>
);
