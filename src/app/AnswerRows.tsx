// The answers of a finished round, a row each, so all of them show at once (WM's usability plan, item 6, 15 Dec
// 2026: a strip swiped sideways showed one and a half of five). A tap on a row opens what was said and the answer.
import type { ReactNode } from 'react';
import { markText, MEDAL_WORD, ROUND_MAX, ScoreBand, scoreBand } from '../engine/scoring';
import { dimensionLabel } from '../engine/questions';
import { inMeasure, Measure } from '../lib/measure';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope } from '../types';
import { ScoreChip } from '../ui/ScoreChip';
import { SheetButton } from '../ui/Sheet';
import { routeHash } from './router';
import type { RoundSummary } from './roundReducer';

export type AnswerRow = {
  key: string;
  /** In bold, then the plain part: "Capital · Peru" where the kinds differ, "Peru · 3.2 s" where they don't. */
  lead: string;
  rest: ReactNode;
  /** The detail's heading, when it isn't the lead alone. */
  title?: string;
  score: number;
  /** Where an answer isn't out of ROUND_MAX (Capital Flight): the points that make a mark, the marks it is out of, and its medal. */
  per?: number;
  outOf?: number;
  band?: ScoreBand;
  /** How it went, in the detail. */
  headline: string;
  /** What was said and the answer, in the detail. */
  facts: Array<[label: string, value: ReactNode]>;
  note?: string;
  /** Its page in Learn. */
  place?: { id: string; name: string };
};

/** "7 out of 20 · bronze": the same line where an answer isn't out of 10. A 0 is a miss. */
const perText = (score: number, per: number, outOf: number | undefined, band: ScoreBand | undefined): string => {
  const mark = Math.floor(score / per);
  const word = mark === 0 ? 'miss' : MEDAL_WORD[band ?? scoreBand(score)];
  return outOf ? `${mark} out of ${outOf} · ${word}` : `${mark} · ${word}`;
};

/** `open`: the number of the row whose window is open as the page opens (from Home's globe: app/openAnswer.ts). */
export const AnswerRows = ({ rows, scope, open = null }: { rows: AnswerRow[]; scope: GeoScope; open?: number | null }) => (
  <ol className="answer-rows" aria-label="Your answers">
    {rows.map((row, index) => (
      <li key={row.key}>
        <SheetButton
          className="answer-row"
          startOpen={index === open}
          title={row.title ?? row.lead}
          label={
            <>
              <ScoreChip score={row.score} band={row.band} per={row.per} outOf={row.outOf} />
              <span className="answer-row-what">
                <strong>{row.lead}</strong> · {row.rest}
              </span>
              <span className="answer-row-more" aria-hidden="true">
                ›
              </span>
            </>
          }
        >
          <div className="answer-detail">
            <p className="answer-detail-mark">
              <ScoreChip score={row.score} band={row.band} per={row.per} outOf={row.outOf} drawn /> <strong>{row.headline}</strong>
              <span className="feedback-mark">{row.per ? perText(row.score, row.per, row.outOf, row.band) : markText(row.score)}</span>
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
    ))}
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
