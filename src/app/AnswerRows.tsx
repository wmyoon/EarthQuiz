// The answers of a finished round, a row each, so all of them show at once (WM's usability plan, item 6, 15 Dec
// 2026: a strip swiped sideways showed one and a half of five). A tap on a row opens what was said and the answer.
import type { ReactNode } from 'react';
import { BAND_GLYPH, ROUND_MAX, ScoreBand, scoreBand } from '../engine/scoring';
import { dimensionLabel } from '../engine/questions';
import { inMeasure, Measure } from '../lib/measure';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope } from '../types';
import { ScoreChip } from '../ui/ScoreChip';
import { SheetButton } from '../ui/Sheet';
import { routeHash } from './router';
import { formatScore } from './roundHelpers';
import type { RoundSummary } from './roundReducer';

export type AnswerRow = {
  key: string;
  /** In bold, then the plain part: "Capital · Peru" where the kinds differ, "Peru · 3.2 s" where they don't. */
  lead: string;
  rest: ReactNode;
  /** The detail's heading, when it isn't the lead alone. */
  title?: string;
  score: number;
  /** Where an answer isn't out of ROUND_MAX (Capital Flight's 500, 1,000 or 2,000): its most, and its band. */
  of?: number;
  band?: ScoreBand;
  /** How it went, in the detail. */
  headline: string;
  /** What was said and the answer, in the detail. */
  facts: Array<[label: string, value: ReactNode]>;
  note?: string;
  /** Its page in Learn. */
  place?: { id: string; name: string };
};

export const AnswerRows = ({ rows, scope }: { rows: AnswerRow[]; scope: GeoScope }) => (
  <ol className="answer-rows" aria-label="Your answers">
    {rows.map((row) => {
      const band = row.band ?? scoreBand(row.score);
      return (
        <li key={row.key}>
          <SheetButton
            className="answer-row"
            title={row.title ?? row.lead}
            label={
              <>
                <span className={`score-chip ${band}`} aria-hidden="true">
                  {BAND_GLYPH[band]}
                </span>
                <span className="answer-row-what">
                  <strong>{row.lead}</strong> · {row.rest}
                </span>
                <span className="answer-row-score">{formatScore(row.score)}</span>
                <span className="answer-row-more" aria-hidden="true">
                  ›
                </span>
              </>
            }
          >
            <div className="answer-detail">
              <p>
                <ScoreChip score={row.score} of={row.of ?? ROUND_MAX} band={row.band} /> <strong>{row.headline}</strong>
              </p>
              <dl className="feedback-answers">
                {row.facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {row.note ? <p className="meta">{row.note}</p> : null}
              {row.place ? (
                <a className="button secondary" href={routeHash({ name: 'learn', scope, place: row.place.id })}>
                  See {row.place.name} in Learn
                </a>
              ) : null}
            </div>
          </SheetButton>
        </li>
      );
    })}
  </ol>
);

/** The rows of a Classic, Daily, Pinpoint or Review round, in the player's units (its results are kept in kilometres). */
export const roundRows = (summary: RoundSummary, measure: Measure): AnswerRow[] =>
  summary.results.map((item, index) => {
    const unit = summary.questions[index]?.unit;
    const place = unit ? shortEnglishName(unit.name) : 'Unknown';
    return {
      key: `${item.dimension}-${unit?.id ?? 'unknown'}-${index}`,
      lead: dimensionLabel(item.dimension),
      rest: place,
      title: `${dimensionLabel(item.dimension)} · ${place}`,
      score: item.finalScore,
      headline: inMeasure(item.feedback, measure),
      facts: [
        ...(item.guessLabel && item.finalScore < ROUND_MAX ? [['You said', inMeasure(item.guessLabel, measure)] as [string, string]] : []),
        ['Answer', inMeasure(item.answerLabel, measure)],
      ],
      note: item.detail && inMeasure(item.detail, measure),
      place: unit ? { id: unit.id, name: place } : undefined,
    };
  });
