import type { ReactNode } from 'react';
import { ROUND_MAX } from '../engine/scoring';
import type { GeoScope, QuestionResult } from '../types';
import { SoundToggle } from '../ui/SoundToggle';
import { averageScore, formatScore, sumScores } from './roundHelpers';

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
};

/**
 * One line during a round and on its summary (Phase 3d, WM #3): the way home, what this is, where you are
 * and the running score. It replaces a card that took a quarter of a phone screen.
 */
export const RoundHeader = ({ scope, title, isRetry, inRound, index, total, liveRoundResults, help }: Props) => {
  const liveRoundScore = liveRoundResults.length > 0 ? averageScore(liveRoundResults) : null;
  return (
    <header className="round-bar">
      <a className="home-link" href={scope === 'world' ? '#/' : '#/china'} aria-label="EarthQuiz: back to Play">
        ←<span className="round-bar-home"> EarthQuiz</span>
      </a>
      {/* A title with its own qualifier ("Pinpoint · Easy") drops the scope on a phone, so it never changes mid-round. */}
      <h1 className={title.includes('·') ? 'round-title qualified' : 'round-title'}>
        {title.includes(' · ') ? (
          <>
            {title.slice(0, title.indexOf(' · '))} <span className="round-scope">{title.slice(title.indexOf(' · ') + 1)}</span>
          </>
        ) : (
          title
        )}{' '}
        <span className="round-scope">· {scope === 'world' ? 'World' : 'China'}</span>
      </h1>
      <p className="round-stats">
        <span>{isRetry ? 'Practice ' : ''}{inRound ? `${index + 1}/${total}` : 'Done'}</span>
        <span className="round-score points" data-one={(liveRoundScore !== null && sumScores(liveRoundResults) === 1) || undefined} aria-label={liveRoundScore === null ? 'No score yet' : `Score ${formatScore(sumScores(liveRoundResults))} of ${formatScore(total * ROUND_MAX)}`}>
          {formatScore(liveRoundScore === null ? 0 : sumScores(liveRoundResults))}
        </span>
      </p>
      {help}
      <SoundToggle />
    </header>
  );
};
