// How an answer is marked: the one table, in a window opened from a result by a link that only explains (board S5
// of the Daily audit; WM, 22 Dec 2026). The figures are the engine's own (scoring.ts), so the two can't disagree,
// and the distances are the ones for the map being played.
import { ESTIMATE_EDGES, HINT_MARKS, MARK_MAX, markOf, pinEdgesKm, ROUND_MAX, MARK_POINTS, scoreBand } from '../engine/scoring';
import { DAILY_MARKS } from '../engine/dailyResult';
import { inMeasure } from '../lib/measure';
import { formatNumber } from '../lib/strings';
import type { GeoScope } from '../types';
import { useMeasure } from '../ui/measure';
import { ScoreChip } from '../ui/ScoreChip';
import { ScoreLegend } from '../ui/ScoreLegend';
import { SheetButton } from '../ui/Sheet';

/** The marks from 10 down to 1, each with the exact score at its line. */
const MARKS = Array.from({ length: MARK_MAX }, (_, i) => ROUND_MAX - i * MARK_POINTS);

export const SCORING_TITLE = 'How scoring works';

/** `daily`: in the Daily, which has no hints and is out of 50. */
export const ScoringTable = ({ scope, daily }: { scope: GeoScope; daily: boolean }) => {
  const measure = useMeasure();
  const km = pinEdgesKm(scope);
  return (
    <div className="scoring-help">
      <p>
        Each answer scores up to {MARK_MAX}.{daily ? ` A Daily is out of ${DAILY_MARKS}.` : ''}
      </p>
      <table className="scoring-table">
        <thead>
          <tr>
            <th scope="col">Mark</th>
            <th scope="col">Population, area: out by up to</th>
            <th scope="col">Location: outside the border by up to</th>
          </tr>
        </thead>
        <tbody>
          {MARKS.map((score, i) => (
            <tr key={score} className={scoreBand(score)}>
              <th scope="row">
                <ScoreChip score={score} />
              </th>
              <td>{ESTIMATE_EDGES[i]} times</td>
              <td>{i === 0 ? 'inside it' : inMeasure(`${formatNumber(km[i])} km`, measure)}</td>
            </tr>
          ))}
          <tr className="miss">
            <th scope="row">
              <ScoreChip score={0} />
            </th>
            <td>more</td>
            <td>further</td>
          </tr>
        </tbody>
      </table>
      <ScoreLegend />
      <p>{scope === 'china' ? 'Outline, capital and Chinese name' : 'Outline and capital'}: {MARK_MAX} or {markOf(0)}.</p>
      {daily ? null : <p>A hint costs {HINT_MARKS} marks.</p>}
    </div>
  );
};

/**
 * The same link on the result of a game that has no table (Quick Pick, Silhouette, Characters, Capital Flight): its rule in
 * a few lines (engine/gameScoring.ts) and, where an answer is out of 10, the medals' key.
 */
export const GameScoringHelp = ({ lines, legend = true }: { lines: readonly string[]; legend?: boolean }) => (
  <SheetButton label={SCORING_TITLE} title={SCORING_TITLE} className="text-button scoring-link">
    <div className="scoring-help">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {legend ? <ScoreLegend /> : null}
    </div>
  </SheetButton>
);

/** The link at the end of a result's line of medals (SummaryMedals). */
export const ScoringHelp = ({ scope, daily }: { scope: GeoScope; daily: boolean }) => (
  <SheetButton label={SCORING_TITLE} title={SCORING_TITLE} className="text-button scoring-link">
    <ScoringTable scope={scope} daily={daily} />
  </SheetButton>
);
