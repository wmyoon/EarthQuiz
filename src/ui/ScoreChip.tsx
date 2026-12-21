// The score chip, one look in every game (visual consistency review, 12 Dec 2026): the band's colour and its
// glyph (●◐○✕), so colour is never the only signal, then the points. `of`: the most there was to score, said on
// the answer just given ("545 of 5,000"), so a score has a scale (WM, 15 Dec 2026); the lists on a summary
// leave it out, as their heading has the total.
import { BAND_GLYPH, ScoreBand, scoreBand } from '../engine/scoring';
import { formatNumber } from '../lib/strings';

/** `band`: where the score isn't out of ROUND_MAX (Capital Flight), the band it counts as. */
export const ScoreChip = ({ score, of, band: given }: { score: number; of?: number; band?: ScoreBand }) => {
  const band = given ?? scoreBand(score);
  return (
    <span className={`score-chip ${band}${of ? ' with-max' : ''}`}>
      <span aria-hidden="true">{BAND_GLYPH[band]} </span>
      {formatNumber(Math.round(score))}
      {of ? <span className="score-max"> of {formatNumber(of)}</span> : null}
    </span>
  );
};
