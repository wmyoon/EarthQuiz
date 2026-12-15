// The answers of a finished round, a row each, so all of them show at once (WM's usability plan, item 6, 15 Dec
// 2026: a strip swiped sideways showed one and a half of five). A tap on a row opens what was said and the answer.
import { BAND_GLYPH, ROUND_MAX, scoreBand } from '../engine/scoring';
import { dimensionLabel } from '../engine/questions';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope } from '../types';
import { ScoreChip } from '../ui/ScoreChip';
import { SheetButton } from '../ui/Sheet';
import { routeHash } from './router';
import { formatScore } from './roundHelpers';
import type { RoundSummary } from './roundReducer';

export const AnswerRows = ({ summary, scope }: { summary: RoundSummary; scope: GeoScope }) => (
  <ol className="answer-rows" aria-label="Your answers">
    {summary.results.map((item, index) => {
      const unit = summary.questions[index]?.unit;
      const kind = dimensionLabel(item.dimension);
      const place = unit ? shortEnglishName(unit.name) : 'Unknown';
      const band = scoreBand(item.finalScore);
      return (
        <li key={`${item.dimension}-${unit?.id ?? 'unknown'}-${index}`}>
          <SheetButton
            className="answer-row"
            title={`${kind} · ${place}`}
            label={
              <>
                <span className={`score-chip ${band}`} aria-hidden="true">
                  {BAND_GLYPH[band]}
                </span>
                <span className="answer-row-what">
                  <strong>{kind}</strong> · {place}
                </span>
                <span className="answer-row-score">{formatScore(item.finalScore)}</span>
                <span className="answer-row-more" aria-hidden="true">
                  ›
                </span>
              </>
            }
          >
            <div className="answer-detail">
              <p>
                <ScoreChip score={item.finalScore} of={ROUND_MAX} /> <strong>{item.feedback}</strong>
              </p>
              <dl className="feedback-answers">
                {item.guessLabel && item.finalScore < ROUND_MAX ? (
                  <div>
                    <dt>You said</dt>
                    <dd>{item.guessLabel}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Answer</dt>
                  <dd>{item.answerLabel}</dd>
                </div>
              </dl>
              {item.detail ? <p className="meta">{item.detail}</p> : null}
              {unit ? (
                <a className="button secondary" href={routeHash({ name: 'learn', scope, place: unit.id })}>
                  See {place} in Learn
                </a>
              ) : null}
            </div>
          </SheetButton>
        </li>
      );
    })}
  </ol>
);
