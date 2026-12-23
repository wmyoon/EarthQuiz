import type { ReactNode } from 'react';
import { ROUND_MAX } from '../engine/scoring';
import type { GeoScope, QuestionResult } from '../types';
import { Leave, LeaveLink } from '../ui/LeaveRound';
import { SoundToggle } from '../ui/SoundToggle';
import { averageScore, formatScore, sumScores } from './roundHelpers';
import { RoundMarks } from './RoundMarks';

type Props = {
  scope: GeoScope;
  /** "Classic", "Daily #12 · 8 Dec", "Pinpoint · Easy", "Review". */
  title: string;
  isRetry: boolean;
  /** False on the summary ("Done"). */
  inRound: boolean;
  index: number;
  total: number;
  /** Results so far, with the answer on screen once it's in. */
  liveRoundResults: QuestionResult[];
  /** A button for how to play (the Daily's ?). */
  help?: ReactNode;
  /** In a round: the ← asks before leaving. */
  leave?: Leave;
};

/**
 * One line during a round and on its summary (Phase 3d, WM #3): the way home, what this is and where you are.
 * In a round that is one row of marks, a mark for each question (board A2; WM, 23 Dec 2026): "1/5" and the running
 * total are gone, and the summary still says "Done" with the total.
 */
export const RoundHeader = ({ scope, title, isRetry, inRound, index, total, liveRoundResults, help, leave }: Props) => {
  const liveRoundScore = liveRoundResults.length > 0 ? averageScore(liveRoundResults) : null;
  // Practising the misses is no longer that Daily or that game: the bar says so, where "Practice 1/5" did.
  const practising = isRetry && inRound;
  return (
    <header className="round-bar">
      <LeaveLink scope={scope} leave={leave} />
      {/* A title with its own qualifier ("Pinpoint · Easy") drops the scope on a phone, so it never changes mid-round. */}
      <h1 className={!practising && title.includes('·') ? 'round-title qualified' : 'round-title'}>
        {practising ? (
          'Practice'
        ) : title.includes(' · ') ? (
          <>
            {title.slice(0, title.indexOf(' · '))} <span className="round-scope">{title.slice(title.indexOf(' · ') + 1)}</span>
          </>
        ) : (
          title
        )}{' '}
        <span className="round-scope">· {scope === 'world' ? 'World' : 'China'}</span>
      </h1>
      {inRound ? (
        <RoundMarks index={index} total={total} results={liveRoundResults} />
      ) : (
        <p className="round-stats">
          <span>Done</span>
          <span className="round-score points" data-one={(liveRoundScore !== null && sumScores(liveRoundResults) === 1) || undefined} aria-label={liveRoundScore === null ? 'No score yet' : `Score ${formatScore(sumScores(liveRoundResults))} of ${formatScore(total * ROUND_MAX)}`}>
            {formatScore(liveRoundScore === null ? 0 : sumScores(liveRoundResults))}
          </span>
        </p>
      )}
      {help}
      <SoundToggle />
    </header>
  );
};
