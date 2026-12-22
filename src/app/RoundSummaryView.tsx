// The end of a Classic, Daily, Pinpoint or Review round (or a practice pass): the score, best and level,
// new Passport stamps, each answer, the Daily's share card, and what to play next.
import { ScoreLegend } from '../ui/ScoreLegend';
import { ReactNode, RefObject } from 'react';
import { msUntilNextDaily } from '../engine/daily';
import type { LevelInfo } from '../engine/levels';
import type { RoundQuestion } from '../engine/picker';
import { ROUND_MAX, STRONG_SCORE } from '../engine/scoring';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { shortEnglishName } from '../lib/strings';
import { loadCards, loadLevel } from '../store/progress';
import type { GeoScope } from '../types';
import { Icon } from '../ui/Icon';
import { LevelProgress } from '../ui/LevelProgress';
import { NewStamps } from '../ui/NewStamps';
import { useMeasure } from '../ui/measure';
import { AnswerRows, roundRows } from './AnswerRows';
import { Route } from './router';
import type { RoundSummary } from './roundReducer';
import { AppMode, formatScore, hoursMinutes, missCount,  sumScores } from './roundHelpers';
import { BestLine } from '../ui/BestLine';

/** `note`: where it came from, in words. `freeze`: what the round did with streak freezes, if anything. */
export type XpResult = { gained: number; before: LevelInfo; after: LevelInfo; note: string; freeze?: string };

type Props = {
  mode: AppMode;
  /** "Classic", "Daily #12 · 8 Dec", "Pinpoint · Easy", "Review". */
  modeTitle: string;
  scope: GeoScope;
  summary: RoundSummary;
  /** Classic and Pinpoint: the best (Pinpoint's is for this setup), and whether this round set it. */
  pinBest: { best: number | null; isNew: boolean };
  /** XP the round earned (null before the first scored round on this screen). */
  xpResult: XpResult | null;
  /** Places this round stamped in the Passport. */
  newStamps: string[];
  roundQuestions: RoundQuestion[];
  /** A played Daily: its share text, what Copy or Share just did, and those two actions (`shareFirst`: the ones to press). */
  daily: { shareText: string; status: string; onCopy: () => void; onShare: () => void; shareFirst: boolean; post?: ReactNode } | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** New Round, Play again or Review more. */
  onStart: () => void;
  /** Pinpoint: back to the intro to change difficulty or region. */
  onChangeSetup: () => void;
  /** A practice pass over the misses. */
  onPractise: () => void;
  onNavigate: (route: Route) => void;
};

export const RoundSummaryView = ({
  mode,
  modeTitle,
  scope,
  summary,
  pinBest,
  xpResult,
  newStamps,
  roundQuestions,
  daily,
  headingRef,
  onStart,
  onChangeSetup,
  onPractise,
  onNavigate,
}: Props) => {
  const isDaily = mode === 'daily';
  const isPinpoint = mode === 'pinpoint';
  const isReview = mode === 'review';
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  const measure = useMeasure();
  return (
    <>
      {/* One pattern in every game: "<Game> complete · <setting> · <World|China>" (visual consistency, 12 Dec 2026). */}
      <p className="eyebrow">
        {summary.isRetry
          ? 'Practice complete (not counted in stats)'
          : (([game, ...rest]) => [`${game} complete`, ...rest].join(' · '))(modeTitle.split(' · '))}{' '}
        · {summary.scope === 'world' ? 'World' : 'China'}
      </p>
      <h2 ref={headingRef} tabIndex={-1}>
        <span className="sr-only">{summary.isRetry ? 'Practice complete, score ' : 'Round complete, score '}</span>
        {/* The score is the headline; what it is out of is set smaller beside it (WM, 21 Dec 2026). */}
        <span className="summary-score">{formatScore(sumScores(summary.results))}</span>{' '}
        <span className="summary-max">/ {formatScore(summary.results.length * ROUND_MAX)}</span>{' '}
        <span className="summary-sub">
          {summary.results.filter((item) => item.finalScore >= STRONG_SCORE).length} of {summary.results.length} strong answers
        </span>
      </h2>
      {(isPinpoint || mode === 'classic') && !summary.isRetry ? (
        <BestLine best={pinBest} setup={isPinpoint} />
      ) : summary.isNewBest ? (
        <p className="badge">New best round!</p>
      ) : null}
      {!summary.isRetry ? (
        xpResult ? (
          <LevelProgress
            info={xpResult.after}
            gained={xpResult.gained}
            note={xpResult.note}
            levelledUp={xpResult.after.level > xpResult.before.level}
          />
        ) : (
          <LevelProgress info={loadLevel()} />
        )
      ) : null}
      {xpResult?.freeze && !summary.isRetry ? (
        <p className="freeze-note">
          <Icon name="snowflake" /> {xpResult.freeze}
        </p>
      ) : null}
      {!summary.isRetry ? (
        <NewStamps scope={scope} names={newStamps.map((id) => shortEnglishName(roundQuestions.find((q) => q.unit.id === id)?.unit.name ?? id))} />
      ) : null}
      {summary.placesChanged ? (
        // A finished Daily naming a place a data update has since changed (U2, WM 14 Dec 2026): the score only.
        <p className="notice" role="status">
          This Daily’s questions can’t be shown: a place in it has changed in an update.
        </p>
      ) : (
        <>
          <ScoreLegend />

          <AnswerRows rows={roundRows(summary, measure)} scope={scope} />
        </>
      )}
      {daily && !summary.isRetry ? (
        <section className="share-card" aria-labelledby="share-heading">
          <h3 id="share-heading">Share your result</h3>
          <pre className="share-text" aria-label="Share text: your score and one coloured square per round, no answers">
            {daily.shareText}
          </pre>
          {/* One line: what Copy or Share just did, otherwise when the next Daily opens (Phase 4). */}
          <p className="share-status meta" role="status">
            {daily.status || `Next Daily in ${hoursMinutes(msUntilNextDaily())} (00:00 UTC).`}
          </p>
          {/* Beta testers only: Post my score, to their leagues (renders nothing for anyone else). */}
          {daily.post}
        </section>
      ) : null}

      <div className="actions-row">
        {daily && !summary.isRetry ? (
          // Copy and Share sit below the share card. With the public boards hidden, Share is the one to press
          // (WM, 11 Dec 2026), or Copy where the browser can't share; otherwise it's Post your score (9 Dec).
          <>
            <button type="button" className={`button ${daily.shareFirst && !canShare ? 'primary' : 'secondary'}`} onClick={daily.onCopy}>
              Copy result
            </button>
            {canShare ? (
              <button type="button" className={`button ${daily.shareFirst ? 'primary' : 'secondary'} share-button`} onClick={daily.onShare}>
                Share…
              </button>
            ) : null}
            <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
              Play Free Play
            </button>
          </>
        ) : isDaily ? (
          <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
            Play Free Play
          </button>
        ) : isReview ? (
          duePlaceCount(loadCards(), scope) ? (
            <button type="button" className="button primary" onClick={onStart}>
              Review more ({Math.min(duePlaceCount(loadCards(), scope), REVIEW_SIZE)})
            </button>
          ) : (
            <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
              Play Free Play
            </button>
          )
        ) : isPinpoint ? (
          <>
            <button type="button" className="button primary" onClick={onStart}>
              Play again
            </button>
            <button type="button" className="button secondary" onClick={onChangeSetup}>
              Change setup
            </button>
          </>
        ) : (
          <button type="button" className="button primary" onClick={onStart}>
            Play again
          </button>
        )}
        {!summary.placesChanged && summary.results.some((item) => item.finalScore < STRONG_SCORE) ? (
          // A short label, so it stays on one line in a two-column row; "unscored" is in its name (and the practice says so).
          <button
            type="button"
            className="button secondary"
            onClick={onPractise}
            aria-label={`Practise ${missCount(summary.results)} ${missCount(summary.results) === 1 ? 'miss' : 'misses'} (unscored)`}
          >
            Practise {missCount(summary.results)} {missCount(summary.results) === 1 ? 'miss' : 'misses'}
          </button>
        ) : null}
      </div>
    </>
  );
};
