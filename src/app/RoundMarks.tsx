// The round's row of marks, in its top bar (board A2 of the Daily audit; WM, 23 Dec 2026): one for each question,
// filled in with each answer's band as it is given. It replaces "1/5", the running total and the heading that named
// the kind of question.
import { BAND_GLYPH, BAND_LABEL, scoreBand } from '../engine/scoring';
import type { QuestionResult } from '../types';

type Props = {
  index: number;
  total: number;
  /** Results so far, with the answer on screen once it's in. */
  results: QuestionResult[];
};

export const RoundMarks = ({ index, total, results }: Props) => (
  <ol className="progress-pill" aria-label={`Question ${index + 1} of ${total}`}>
    {Array.from({ length: total }, (_, at) => {
      const result = results[at];
      const band = result ? scoreBand(result.finalScore) : null;
      return (
        <li
          key={at}
          className={band ? `dot done ${band}` : at === index ? 'dot current' : 'dot'}
          aria-current={at === index ? 'step' : undefined}
          aria-label={band ? `Question ${at + 1}: ${BAND_LABEL[band]}` : `Question ${at + 1}`}
        >
          {band ? <span aria-hidden="true">{BAND_GLYPH[band]}</span> : null}
        </li>
      );
    })}
  </ol>
);
