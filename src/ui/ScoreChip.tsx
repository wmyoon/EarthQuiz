// The score chip, one look in every game (visual consistency review, 12 Dec 2026): the band's colour and its
// glyph (●◐○✕), so colour is never the only signal, then the points.
import { BAND_GLYPH, scoreBand } from '../engine/scoring';
import { formatNumber } from '../lib/strings';

export const ScoreChip = ({ score }: { score: number }) => {
  const band = scoreBand(score);
  return (
    <span className={`score-chip ${band}`}>
      <span aria-hidden="true">{BAND_GLYPH[band]} </span>
      {formatNumber(Math.round(score))}
    </span>
  );
};
