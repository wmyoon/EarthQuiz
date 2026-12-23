// The round's row of marks, in its top bar (boards A2 and S2 of the Daily audit; WM, 23 Dec 2026): a disc for each
// question, filled in with each answer's mark in its medal's colour as it is given. It replaces "1/5", the running
// total and the heading that named the kind of question.
import { markOf, markText, scoreBand } from '../engine/scoring';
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
      return (
        <li
          key={at}
          className={result ? `dot done ${scoreBand(result.finalScore)}` : at === index ? 'dot current' : 'dot'}
          aria-current={at === index ? 'step' : undefined}
          aria-label={result ? `Question ${at + 1}: ${markText(result.finalScore).replace(' · ', ', ')}` : `Question ${at + 1}`}
        >
          {result ? <span aria-hidden="true">{markOf(result.finalScore)}</span> : null}
        </li>
      );
    })}
  </ol>
);
