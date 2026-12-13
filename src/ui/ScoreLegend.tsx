// The key to the score chips' bands, under the level bar on every points summary (visual consistency, 12 Dec 2026).
import { BAND_GLYPH } from '../engine/scoring';

export const ScoreLegend = () => (
  <p className="score-legend" aria-hidden="true">
    <span className="score-chip great">{BAND_GLYPH.great}</span> 4,000+ great{' '}
    <span className="score-chip good">{BAND_GLYPH.good}</span> 2,000+ good{' '}
    <span className="score-chip close">{BAND_GLYPH.close}</span> 500+ close{' '}
    <span className="score-chip miss">{BAND_GLYPH.miss}</span> under 500
  </p>
);
