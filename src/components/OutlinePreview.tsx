import { useEffect, useMemo, useState } from 'react';
import { shapeOf, useOutlines } from '../app/useOutlines';
import { askedFor } from '../data/outlines';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { fittedScene, geometryToFittedPath } from '../lib/geo';

type OutlinePreviewProps = {
  /** Undefined while it's on its way: the frame is there, at its full size, and soon says so. */
  geometry?: RegionGeometry;
  label?: string;
  compact?: boolean;
  /** The part of it that isn't grey on the maps, for an island that partly is (Cyprus; WM, 16 Dec 2026). */
  counted?: RegionGeometry;
  /**
   * Places drawn around the shape as outlines only, in one shared frame (Silhouette's neighbour
   * clues). Never named: no title, label or id on them.
   */
  around?: RegionGeometry[];
};

const NONE: RegionGeometry[] = [];
const VIEWBOX_WIDTH = 280;
const VIEWBOX_HEIGHT = 220;

export const OutlinePreview = ({ geometry, label = 'Outline shape', compact = false, counted, around = NONE }: OutlinePreviewProps) => {
  const scene = useMemo(() => {
    if (!geometry) return { target: '', others: [] };
    const others = counted ? [...around, counted] : around;
    return others.length
      ? fittedScene(geometry, others, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 18)
      : { target: geometryToFittedPath(geometry, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 18), others: [] };
  }, [geometry, counted, around]);

  return (
    <figure className={compact ? 'outline-preview compact' : 'outline-preview'}>
      <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} role="img" aria-label={geometry ? label : 'Loading…'}>
        {scene.others.slice(0, around.length).map((d, i) => (
          <path key={i} d={d} className="outline-around" fill="none" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={scene.target} fill={counted ? 'var(--color-context-land)' : 'currentColor'} stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        {counted ? <path d={scene.others[around.length]} fill="currentColor" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" /> : null}
        {'marker' in scene && scene.marker ? (
          <circle className="outline-marker" cx={scene.marker.cx} cy={scene.marker.cy} r={scene.marker.r} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : null}
        {geometry ? null : (
          <text className="outline-loading" x={VIEWBOX_WIDTH / 2} y={VIEWBOX_HEIGHT / 2}>
            Loading…
          </text>
        )}
      </svg>
    </figure>
  );
};

/** How long a place waits for its accurate outline where the map's shape is in already. */
const WAIT_MS = 3000;

/** One place's outline in the quiz and Learn, which have the maps too: their shape is drawn if the accurate one can't be had or is slow. */
export const PlaceOutline = ({ scope, unit, label, compact }: { scope: GeoScope; unit: GeoUnitRecord; label: string; compact?: boolean }) => {
  const [outline] = useOutlines(scope, [unit.id]);
  const waiting = outline === undefined;
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setTimeout(() => setLate(unit.id), WAIT_MS - askedFor(unit.id)); // a round asks for its outlines at its start
    return () => window.clearTimeout(timer);
  }, [waiting, unit.id]);
  const shape = shapeOf(unit, waiting && late === unit.id ? null : outline);
  return <OutlinePreview geometry={shape?.geometry} counted={shape?.counted} label={label} compact={compact} />;
};
