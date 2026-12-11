// The end of a Classic, Daily, Pinpoint or Review round (or a practice pass): the score, best and level,
// new Passport stamps, each answer, the Daily's share card, and what to play next.
import { ReactNode, RefObject } from 'react';
import { msUntilNextDaily } from '../engine/daily';
import type { LevelInfo } from '../engine/levels';
import type { RoundQuestion } from '../engine/picker';
import { dimensionLabel } from '../engine/questions';
import { BAND_GLYPH, ROUND_MAX, STRONG_SCORE } from '../engine/scoring';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { shortEnglishName } from '../lib/strings';
import { loadCards, loadLevel } from '../store/progress';
import type { GeoScope } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { Route, routeHash } from './router';
import type { RoundSummary } from './roundReducer';
import { AppMode, formatScore, hoursMinutes, missCount, scopeLabel, scoreChipClass, sumScores } from './roundHelpers';

export type XpResult = { gained: number; before: LevelInfo; after: LevelInfo };

type Props = {
  mode: AppMode;
  /** "Classic", "Daily #12 · 8 Dec", "Pinpoint · Easy", "Review". */
  modeTitle: string;
  scope: GeoScope;
  summary: RoundSummary;
  /** Pinpoint: the best with this setup, and whether this round set it. */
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
  return (
    <>
      <p className="eyebrow">
        {summary.isRetry
          ? 'Practice complete (not counted in stats)'
          : isDaily || isPinpoint
            ? `${modeTitle} complete`
            : isReview
              ? 'Review complete'
              : 'Round complete'}{' '}
        · {scopeLabel(summary.scope)}
      </p>
      <h2 ref={headingRef} tabIndex={-1}>
        <span className="sr-only">{summary.isRetry ? 'Practice complete, score ' : 'Round complete, score '}</span>
        {formatScore(sumScores(summary.results))} / {formatScore(summary.results.length * ROUND_MAX)}{' '}
        <span className="summary-sub">
          {summary.results.filter((item) => item.finalScore >= STRONG_SCORE).length} of {summary.results.length} strong answers
        </span>
      </h2>
      {isPinpoint && !summary.isRetry ? (
        pinBest.isNew ? (
          <p className="badge">New best for this setup!</p>
        ) : pinBest.best !== null ? (
          <p className="meta">Your best with this setup: {formatScore(pinBest.best)}</p>
        ) : null
      ) : summary.isNewBest ? (
        <p className="badge">New best round!</p>
      ) : null}
      {!summary.isRetry ? (
        xpResult ? (
          <LevelProgress
            info={xpResult.after}
            gained={xpResult.gained}
            levelledUp={xpResult.after.level > xpResult.before.level}
          />
        ) : (
          <LevelProgress info={loadLevel()} />
        )
      ) : null}
      {!summary.isRetry && newStamps.length > 0 ? (
        <p className="passport-new">
          New Passport {newStamps.length === 1 ? 'stamp' : 'stamps'}:{' '}
          {newStamps
            .map((id) => roundQuestions.find((q) => q.unit.id === id)?.unit.name ?? id)
            .map((name) => shortEnglishName(name))
            .join(', ')}
          .{' '}
          <a className="mini-button" href={`#/passport/${scope}`}>See your Passport</a>
        </p>
      ) : null}
      <p className="score-legend" aria-hidden="true">
        <span className="score-chip great">{BAND_GLYPH.great}</span> 4,000+ great{' '}
        <span className="score-chip good">{BAND_GLYPH.good}</span> 2,000+ good{' '}
        <span className="score-chip close">{BAND_GLYPH.close}</span> 500+ close{' '}
        <span className="score-chip miss">{BAND_GLYPH.miss}</span> under 500
      </p>

      <ol className="result-list" aria-label="Your answers: swipe for more" tabIndex={0}>
        {summary.results.map((item, index) => {
          const question = summary.questions[index];
          return (
            <li key={`${item.dimension}-${question?.unit.id ?? 'unknown'}-${index}`}>
              <div className="result-main">
                <span className="result-title">
                  {dimensionLabel(item.dimension)} ·{' '}
                  {question ? (
                    <a href={routeHash({ name: 'learn', scope, place: question.unit.id })}>{shortEnglishName(question.unit.name)}</a>
                  ) : (
                    'Unknown'
                  )}
                </span>
                <span className="result-answers">
                  {item.finalScore >= ROUND_MAX ? (
                    <>✓ {item.answerLabel}</>
                  ) : (
                    <>
                      {item.guessLabel} → <strong>{item.answerLabel}</strong>
                    </>
                  )}
                </span>
              </div>
              <span className={scoreChipClass(item.finalScore)}>{formatScore(item.finalScore)}</span>
            </li>
          );
        })}
      </ol>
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
            {canShare ? (
              <button type="button" className={`button ${daily.shareFirst ? 'primary' : 'secondary'} share-button`} onClick={daily.onShare}>
                Share…
              </button>
            ) : null}
            <button type="button" className={`button ${daily.shareFirst && !canShare ? 'primary' : 'secondary'}`} onClick={daily.onCopy}>
              Copy result
            </button>
            <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
              Play a Classic round
            </button>
          </>
        ) : isDaily ? (
          <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
            Play a Classic round
          </button>
        ) : isReview ? (
          duePlaceCount(loadCards(), scope) ? (
            <button type="button" className="button primary" onClick={onStart}>
              Review more ({Math.min(duePlaceCount(loadCards(), scope), REVIEW_SIZE)})
            </button>
          ) : (
            <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
              Play a Classic round
            </button>
          )
        ) : isPinpoint ? (
          <>
            <button type="button" className="button primary" onClick={onStart}>
              Play again
            </button>
            <button type="button" className="button secondary" onClick={onChangeSetup}>
              Change difficulty or region
            </button>
          </>
        ) : (
          <button type="button" className="button primary" onClick={onStart}>
            New Round
          </button>
        )}
        {summary.results.some((item) => item.finalScore < STRONG_SCORE) ? (
          <button type="button" className="button secondary" onClick={onPractise}>
            Practise {missCount(summary.results)} {missCount(summary.results) === 1 ? 'miss' : 'misses'} (unscored)
          </button>
        ) : null}
      </div>
    </>
  );
};
