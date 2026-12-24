// The score chip, one look in every game: a disc in the medal's colour with the answer's mark in it (WM, 22 Dec
// 2026; boards S1 and S2 of the Daily audit). The mark is a figure, so colour is never the only signal. It took the
// place of a band of colour with a glyph and the points ("● 5,000 of 5,000"), and is a fraction of its width.
import { MARK_MAX, MEDAL_WORD, ScoreBand, markOf, medalWord, scoreBand } from '../engine/scoring';

type Props = {
  /** The answer's exact score. */
  score: number;
  /** Where the answer isn't out of ROUND_MAX (Capital Flight): the medal it counts as, the points that make a mark there, and the marks the answer is out of. */
  band?: ScoreBand;
  per?: number;
  outOf?: number;
  /** The words beside it already say the mark and the medal: the disc is then only drawn. (Otherwise it has them for a
   *  screen reader, ending in a full stop: a row's name is then "10 out of 10, gold. Outline · Croatia".) */
  drawn?: boolean;
};

/** "4 out of 10, bronze" or, in Capital Flight, "7 out of 20, bronze": the mark and its medal for a screen reader. A 0 is a miss. */
export const chipWords = ({ score, band, per, outOf }: Omit<Props, 'drawn'>): string => {
  if (!per) return `${markOf(score)} out of ${MARK_MAX}, ${medalWord(score)}`;
  const mark = Math.floor(score / per);
  const word = mark === 0 ? 'miss' : MEDAL_WORD[band ?? scoreBand(score)];
  return outOf ? `${mark} out of ${outOf}, ${word}` : `${mark} marks, ${word}`;
};

export const ScoreChip = ({ score, band, per, outOf, drawn = false }: Props) => {
  const mark = per ? Math.floor(score / per) : markOf(score);
  const medal = band ?? scoreBand(score);
  return (
    <span className={`score-chip mark-disc ${medal}`} aria-hidden={drawn || undefined}>
      <span aria-hidden="true">{mark}</span>
      {drawn ? null : <span className="sr-only">{chipWords({ score, band, per, outOf })}.</span>}
    </span>
  );
};

/** A medal's disc with nothing in it, for a key or a count: gold, silver, bronze, or the empty one. */
export const MedalDisc = ({ medal }: { medal: ScoreBand }) => <span className={`score-chip mark-disc mark-disc-key ${medal}`} aria-hidden="true" />;
