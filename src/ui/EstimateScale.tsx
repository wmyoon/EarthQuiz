// Where an estimate landed, on the answer to a Population or an Area question (engine/estimateScale.ts). The picture is
// for the eye; what it shows is in words over it ("1.53 times too big", "4 out of 10 · bronze") and beside it.
import type { CSSProperties } from 'react';
import { HALF_AND_DOUBLE, landing, MEDAL_STRETCHES } from '../engine/estimateScale';
import './estimate-scale.css';

/** `guess` and `actual` in the same unit; `said` and `answer` are what the player reads. */
type Props = { guess: number; actual: number; said: string; answer: string };

export const EstimateScale = ({ guess, actual, said, answer }: Props) => {
  const { at, past } = landing(guess, actual);
  return (
    <div className="estimate-scale" style={{ '--at': `${at}%` } as CSSProperties}>
      <p className="estimate-said">
        <span>
          You said <strong>{said}</strong>
        </span>
      </p>
      <div className="estimate-line" aria-hidden="true">
        {MEDAL_STRETCHES.map(({ band, reach }) => (
          <i key={band} className={`stretch ${band}`} style={{ left: `${50 - reach}%`, right: `${50 - reach}%` }} />
        ))}
        <i className="answer-mark" />
        <i className={past ? `said-mark past ${past}` : 'said-mark'} />
      </div>
      <p className="estimate-ends" aria-hidden="true">
        <span style={{ left: `${50 - HALF_AND_DOUBLE}%` }}>half</span>
        <span style={{ left: `${50 + HALF_AND_DOUBLE}%` }}>double</span>
      </p>
      <p className="estimate-answer">
        Answer <strong>{answer}</strong>
      </p>
    </div>
  );
};
