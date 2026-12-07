import { useMemo } from 'react';
import { RegionGeometry } from '../types';
import { fittedScene, geometryToFittedPath } from '../lib/geo';

type OutlinePreviewProps = {
  geometry: RegionGeometry;
  label?: string;
  compact?: boolean;
  /**
   * Places drawn around the shape as outlines only, in one shared frame (Silhouette's neighbour
   * clues). Never named: no title, label or id on them.
   */
  around?: RegionGeometry[];
};

const VIEWBOX_WIDTH = 280;
const VIEWBOX_HEIGHT = 220;

export const OutlinePreview = ({ geometry, label = 'Outline shape', compact = false, around }: OutlinePreviewProps) => {
  const scene = useMemo(
    () =>
      around?.length
        ? fittedScene(geometry, around, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 18)
        : { target: geometryToFittedPath(geometry, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 18), others: [] },
    [geometry, around],
  );

  return (
    <figure className={compact ? 'outline-preview compact' : 'outline-preview'}>
      <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} role="img" aria-label={label}>
        {scene.others.map((d, i) => (
          <path key={i} d={d} className="outline-around" fill="none" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={scene.target} fill="currentColor" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        {'marker' in scene && scene.marker ? (
          <circle className="outline-marker" cx={scene.marker.cx} cy={scene.marker.cy} r={scene.marker.r} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : null}
      </svg>
    </figure>
  );
};
