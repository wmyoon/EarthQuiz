// The top of every game's result (boards S3 of the Daily audit; the other games since package 6b): the marks, large,
// with what they are out of beside them and one thing at the far end of the line (a Daily's name, or how many were
// right); then the medals won, with a link that only explains how the game is marked.
import type { ReactNode, RefObject } from 'react';
import { MEDAL_WORD, ScoreBand } from '../engine/scoring';
import { MedalDisc } from '../ui/ScoreChip';

/** What the number is of: "out of 50", or its own words (Size Off's chain is "in a row"). */
type Of = { most: number; of?: undefined } | { most?: undefined; of: string };
type HeadProps = Of & {
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** "Round complete" (the default) or "Practice complete": said first to a screen reader. */
  done?: string;
  marks: number;
  /** At the far end of the line, in words: "Explorer", "7 of 10 correct". */
  end?: string | null;
  /** How the far end is set: a Daily's name large, a count small. */
  endClass?: 'summary-name' | 'summary-count';
};

/**
 * Its name for a screen reader is written out whole ("Round complete: 17 out of 50. Explorer"): put together from
 * the pieces, a browser reads a gap before the full stop.
 */
export const SummaryHead = ({ headingRef, done = 'Round complete', marks, most, of = `out of ${most}`, end, endClass = 'summary-count' }: HeadProps) => (
  <h2 ref={headingRef} tabIndex={-1} className="summary-head" aria-label={`${done}: ${marks} ${of}${end ? `. ${end}` : ''}`}>
    {/* The marks are the headline; what they are out of is set smaller beside them (WM, 21 and 23 Dec 2026). */}
    <span className="summary-score">{marks}</span> <span className="summary-max">{of}</span>
    {end ? <span className={endClass}>{end}</span> : null}
  </h2>
);

/** "1 gold, 2 bronze": the medals won, in the order of their worth, and at the far end the link (`children`). */
export const SummaryMedals = ({ medals, children }: { medals: readonly ScoreBand[]; children?: ReactNode }) => {
  const won = (['great', 'good', 'close'] as const).map((medal) => [medal, medals.filter((got) => got === medal).length] as const).filter(([, count]) => count > 0);
  return (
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
      {children}
    </div>
  );
};
