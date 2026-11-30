import { useMemo } from 'react';
import { RegionGeometry } from '../types';
import { geometryToFittedPath } from '../lib/geo';

type OutlinePreviewProps = {
  geometry: RegionGeometry;
  label?: string;
  compact?: boolean;
};

const VIEWBOX_WIDTH = 280;
const VIEWBOX_HEIGHT = 220;

export const OutlinePreview = ({ geometry, label = 'Outline shape', compact = false }: OutlinePreviewProps) => {
  const path = useMemo(() => geometryToFittedPath(geometry, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 18), [geometry]);

  return (
    <figure className={compact ? 'outline-preview compact' : 'outline-preview'}>
      <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} role="img" aria-label={label}>
        <path d={path} fill="currentColor" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  );
};
