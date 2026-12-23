// The end of a Classic, Daily, Pinpoint or Review round (or a practice pass): the marks (and, for a Daily, the name
// of the result), best and level, new Passport stamps, each answer, the Daily's share card, and what to do next.
import { ReactNode, RefObject } from 'react';
import { msUntilNextDaily } from '../engine/daily';
import { perfectLine, resultName } from '../engine/dailyResult';
import type { LevelInfo } from '../engine/levels';
import type { RoundQuestion } from '../engine/picker';
import { MARK_MAX, marksOf, MEDAL_WORD, scoreBand } from '../engine/scoring';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { shortEnglishName } from '../lib/strings';
import { loadCards, loadLevel } from '../store/progress';
import type { GeoScope } from '../types';
import { Icon } from '../ui/Icon';
import { MedalDisc } from '../ui/ScoreChip';
import { LevelProgress } from '../ui/LevelProgress';
import { NewStamps } from '../ui/NewStamps';
import { useMeasure } from '../ui/measure';
import { AnswerRows, roundRows } from './AnswerRows';
import { Route } from './router';
import type { RoundSummary } from './roundReducer';
import { AppMode, hoursMinutes, missCount } from './roundHelpers';
import { ScoringHelp } from './ScoringHelp';
import { BestLine } from '../ui/BestLine';

/** `note`: where it came from, in words. `freeze`: what the round did with streak freezes, if anything. */
export type XpResult = { gained: number; before: LevelInfo; after: LevelInfo; note: string; freeze?: string };

type Props = {
  mode: AppMode;
  /** "Classic", "Daily #12 · 8 Dec", "Pinpoint · Easy", "Review". */
  modeTitle: string;
  scope: GeoScope;
  summary: RoundSummary;
  /** Classic, Pinpoint and the Daily: the best in marks (Pinpoint's is for this setup), and whether this round set it. */
  pinBest: { best: number | null; isNew: boolean };
  /** XP the round earned (null before the first scored round on this screen). */
  xpResult: XpResult | null;
  /** Places this round stamped in the Passport. */
  newStamps: string[];
  roundQuestions: RoundQuestion[];
  /**
   * A played Daily: its share text, what Copy or Share just did, and those two actions; `seconds`: how long its answers
   * took, for a perfect day's line (null if not kept).
   */
  daily: { shareText: string; status: string; onCopy: () => void; onShare: () => void; seconds: number | null; post?: ReactNode } | null;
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
  const scores = summary.results.map((item) => item.finalScore);
  const marks = marksOf(scores);
  const most = scores.length * MARK_MAX;
  // A Daily's result has a name for each ten marks; a perfect one has its own line in that place (WM, 23 Dec 2026).
  const named = isDaily && !summary.isRetry && scores.length > 0 ? (marks === most ? perfectLine(daily?.seconds ?? null) : resultName(marks)) : null;
  // "1 gold, 2 bronze": the medals won, in the order of their worth.
  const won = (['great', 'good', 'close'] as const).map((medal) => [medal, scores.filter((score) => scoreBand(score) === medal).length] as const).filter(([, count]) => count > 0);
  const toPractise = missCount(summary.results);
  // A short label, so it stays on one line in a two-column row; "unscored" is in its name (and the practice says so).
  const practise =
    !summary.placesChanged && toPractise > 0 ? (
      <button type="button" className="button secondary" onClick={onPractise} aria-label={`Practise ${toPractise} again (unscored)`}>
        Practise {toPractise} again
      </button>
    ) : null;
  return (
    <>
      {/* One pattern in every game: "<Game> complete · <setting> · <World|China>" (visual consistency, 12 Dec 2026). */}
      <p className="eyebrow">
        {summary.isRetry
          ? 'Practice complete (not counted in stats)'
          : (([game, ...rest]) => [`${game} complete`, ...rest].join(' · '))(modeTitle.split(' · '))}{' '}
        · {summary.scope === 'world' ? 'World' : 'China'}
      </p>
      {/* Its name for a screen reader is written out whole ("Round complete: 17 out of 50. Explorer"): put together
          from the pieces below, a browser reads a gap before the full stop. */}
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="summary-head"
        aria-label={`${summary.isRetry ? 'Practice complete' : 'Round complete'}: ${marks} out of ${most}${named ? `. ${named}` : ''}`}
      >
        {/* The marks are the headline; what they are out of is set smaller beside them (WM, 21 and 23 Dec 2026). */}
        <span className="summary-score">{marks}</span> <span className="summary-max">out of {most}</span>
        {named ? <span className="summary-name">{named}</span> : null}
      </h2>
      {/* The medals won, and a link that only explains: how an answer is marked (board S3). */}
      <div className="summary-medals">
        <span className="summary-medal-counts">
          {won.length
            ? won.map(([medal, count]) => (
                <span key={medal}>
                  <MedalDisc medal={medal} /> {count} {MEDAL_WORD[medal]}
                </span>
              ))
            : 'No medals'}
        </span>
        {summary.placesChanged ? null : <ScoringHelp scope={scope} daily={isDaily} />}
      </div>
      {/* The Daily has a best of its own (22 Dec 2026; it was once compared with Free Play's). Its result says so only
          when the day beat it: the best itself is for its record page, and this page has no line to spare. */}
      {(isPinpoint || mode === 'classic' || (isDaily && pinBest.isNew)) && !summary.isRetry ? <BestLine best={pinBest} setup={isPinpoint} /> : null}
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
        <AnswerRows rows={roundRows(summary, measure)} scope={scope} />
      )}
      {daily && !summary.isRetry ? (
        <section className="share-card" aria-labelledby="share-heading">
          <h3 id="share-heading">Share your result</h3>
          <pre className="share-text" aria-label="Share text: your score and one coloured disc per answer, no answers">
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
        {/* A played Daily ends with two buttons on one line: Practise on the left, the highlighted one on the right. */}
        {daily && !summary.isRetry ? practise : null}
        {daily && !summary.isRetry ? (
          // One button to pass the result on (the audit's "five buttons"): Share where the browser can, Copy where
          // it can't. Free Play is a tap away on Games, and no longer a button here.
          canShare ? (
            <button type="button" className="button primary share-button" onClick={daily.onShare}>
              Share
            </button>
          ) : (
            <button type="button" className="button primary" onClick={daily.onCopy}>
              Copy result
            </button>
          )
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
        {daily && !summary.isRetry ? null : practise}
      </div>
    </>
  );
};
