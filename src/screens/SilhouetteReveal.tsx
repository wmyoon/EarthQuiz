// Silhouette's answer: one slim row with the place on a small globe, the score and a fact. Its name is the heading.
import { scoreBand } from '../engine/scoring';
import { areaFigure, areaUnit } from '../lib/measure';
import { GeoScope, GeoUnitRecord } from '../types';
import { useMeasure } from '../ui/measure';
import { ScoreChip } from '../ui/ScoreChip';
import { MiniGlobe } from './MiniGlobe';

/** The middle of the smallest circle that holds all of China. */
const CHINA_MIDDLE = { lng: 104, lat: 40 };

export const SilhouetteReveal = ({ scope, target, score, nearMiss }: { scope: GeoScope; target: GeoUnitRecord; score: number; nearMiss: boolean }) => {
  const measure = useMeasure();
  return (
    <section className={`feedback silhouette-reveal ${scoreBand(score)}`}>
      {/* China: the whole country, in the middle and twice as big, with the place marked (WM, 11 Dec 2026). */}
      <MiniGlobe scope={scope} targetId={target.id} centre={scope === 'china' ? CHINA_MIDDLE : target.labelPoint} zoom={scope === 'china' ? 2 : 1} />
      <div className="silhouette-reveal-text">
        <div className="silhouette-reveal-score">
          <ScoreChip score={score} />
          {/* Why an outline not solved still scores (World): said beside the score, in words. */}
          {nearMiss ? <span className="reveal-note">for finding a neighbour</span> : null}
        </div>
        <p className="reveal-fact">
          Capital <strong>{target.capitalPrimary}</strong> · <strong>{areaFigure(target.areaKm2.value, measure)}</strong>{'\u00a0'}{areaUnit(measure)}
        </p>
      </div>
    </section>
  );
};
