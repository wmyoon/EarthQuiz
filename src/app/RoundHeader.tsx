import type { ReactNode } from 'react';
import { MARK_MAX, marksOf } from '../engine/scoring';
import type { Route } from './router';
import type { GeoScope, QuestionResult } from '../types';
import { Leave, LeaveLink } from '../ui/LeaveRound';
import { SoundToggle } from '../ui/SoundToggle';
import { RoundMarks } from './RoundMarks';

type Props = {
  scope: GeoScope;
  /** "Classic", "Daily #12 · 8 Dec", "Pinpoint · Well-known", "Review". */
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
  /** Where the ← leads, if not Games. */
  back?: Route;
  /**
   * A name of two words too long for a phone's bar beside a round's marks ("Free Practice", WM's name of 26 Dec 2026)
   * stands there on two lines, whole, where it would be cut short ("Free Practi…").
   */
  stacks?: boolean;
};

/**
 * One line during a round and on its summary (Phase 3d, WM #3): the way home, what this is and where you are.
 * In a round that is one row of marks, a mark for each question (board A2; WM, 23 Dec 2026): "1/5" and the running
 * total are gone, and the summary still says "Done" with the round's marks.
 */
export const RoundHeader = ({ scope, title, isRetry, inRound, index, total, liveRoundResults, help, leave, back, stacks }: Props) => {
  const marks = marksOf(liveRoundResults.map((result) => result.finalScore));
  // Practising the misses is no longer that Daily or that game: the bar says so, where "Practice 1/5" did.
  const practising = isRetry && inRound;
  return (
    <header className="round-bar">
      <LeaveLink scope={scope} leave={leave} back={back} />
      {/* A title with its own qualifier ("Pinpoint · Well-known") drops the scope on a phone, so it never changes mid-round. */}
      <h1 className={!practising && title.includes('·') ? 'round-title qualified' : stacks && !practising ? 'round-title stacks' : 'round-title'}>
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
          <span className="round-score" aria-label={liveRoundResults.length ? `${marks} out of ${total * MARK_MAX}` : 'No score yet'}>
            {marks}/{total * MARK_MAX}
          </span>
        </p>
      )}
      {help}
      <SoundToggle />
    </header>
  );
};
