// The answers of a finished round, a row each, so all of them show at once (WM's usability plan, item 6, 15 Dec
// 2026: a strip swiped sideways showed one and a half of five). A tap on a row opens what was said and the answer.
import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { GameMode } from '../api/contract';
import { betaStatus, useBeta } from '../beta/state';
import { markText, MEDAL_WORD, ROUND_MAX, ScoreBand, scoreBand } from '../engine/scoring';
import { dimensionLabel } from '../engine/questions';
import { figureSource } from '../engine/sources';
import { inMeasure, Measure } from '../lib/measure';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope, QuizDimension } from '../types';
import { ScoreChip } from '../ui/ScoreChip';
import { SheetButton } from '../ui/Sheet';
import { MistakeForm } from '../ui/TesterNote';
import { routeHash } from './router';
import type { RoundSummary } from './roundReducer';

export type AnswerRow = {
  key: string;
  /** In bold, then the plain part: "Capital · Peru" where the kinds differ, "Peru · 3.2 s" where they don't. With no plain part, the bold one alone. */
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
  /** Where a figure comes from, and when it is of. */
  source?: string | null;
  /** Its page in Learn. */
  place?: { id: string; name: string };
  /** The kind of question it was, for a mistake reported in it. */
  asking: QuizDimension;
};

/** "7 out of 20 · bronze": the same line where an answer isn't out of 10. A 0 is a miss. */
const perText = (score: number, per: number, outOf: number | undefined, band: ScoreBand | undefined): string => {
  const mark = Math.floor(score / per);
  const word = mark === 0 ? 'miss' : MEDAL_WORD[band ?? scoreBand(score)];
  return outOf ? `${mark} out of ${outOf} · ${word}` : `${mark} · ${word}`;
};

/**
 * What a row's window says: how it went, what was said and the answer. Home's globe opens the same window (Front.tsx).
 * A tester who has joined can report a mistake in the question (WM, 24 Dec 2026): a link above the way to Learn, as
 * most people there have nothing to report. Its form takes the answer's place in the window until it's sent or left.
 */
export const AnswerDetail = ({ row, scope, game }: { row: AnswerRow; scope: GeoScope; game: GameMode }) => {
  const [mistake, setMistake] = useState<'closed' | 'open' | 'sent'>('closed');
  const joined = betaStatus(useBeta()) === 'joined';
  const box = useRef<HTMLTextAreaElement | null>(null);
  const link = useRef<HTMLButtonElement | null>(null);
  const done = useRef<HTMLParagraphElement | null>(null);
  // Drawn at once, so that the focus can move inside the tap itself: an iPhone raises its keyboard only then.
  const show = (state: typeof mistake, focus: { current: HTMLElement | null }): void => {
    flushSync(() => setMistake(state));
    focus.current?.focus();
  };
  if (mistake === 'open' && row.place) {
    return (
      <MistakeForm
        question={{ mode: game, scope, place: row.place.id, asking: row.asking }}
        boxRef={box}
        onSent={() => show('sent', done)}
        onCancel={() => show('closed', link)}
      />
    );
  }
  return (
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
      {row.source ? <p className="meta">Source: {row.source}</p> : null}
      {row.note ? <p className="meta">{row.note}</p> : null}
      {!row.place || !joined ? null : mistake === 'sent' ? (
        <p className="meta mistake-sent" role="status" tabIndex={-1} ref={done}>
          Sent. EarthQuiz will check this question.
        </p>
      ) : (
        <button type="button" className="text-button mistake-link" ref={link} onClick={() => show('open', box)}>
          Report a mistake
        </button>
      )}
      {row.place ? (
        <a className="button secondary" href={routeHash({ name: 'learn', scope, place: row.place.id })}>
          See {row.place.name} in Learn
        </a>
      ) : null}
    </div>
  );
};

/** `game`: the game the round was of, for a mistake reported in one of its questions. */
export const AnswerRows = ({ rows, scope, game }: { rows: AnswerRow[]; scope: GeoScope; game: GameMode }) => (
  <ol className="answer-rows" aria-label="Your answers">
    {rows.map((row) => (
      <li key={row.key}>
        <SheetButton
          className="answer-row"
          title={row.title ?? row.lead}
          label={
            <>
              <ScoreChip score={row.score} band={row.band} per={row.per} outOf={row.outOf} />
              <span className="answer-row-what">
                <strong>{row.lead}</strong>
                {row.rest ? <> · {row.rest}</> : null}
              </span>
              <span className="answer-row-more" aria-hidden="true">
                ›
              </span>
            </>
          }
        >
          <AnswerDetail row={row} scope={scope} game={game} />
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
      source: unit && figureSource(item.dimension, unit),
      note: item.detail && inMeasure(item.detail, measure),
      place: unit ? { id: unit.id, name: place } : undefined,
      asking: item.dimension,
    };
  });
