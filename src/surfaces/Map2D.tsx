// The flat map as a surface: Equal Earth for the World, Albers for China (WorldMapPicker does the work).
import { WorldMapPicker } from '../components/WorldMapPicker';
import { showGuessOnReveal, SurfaceProps } from './types';

export const Map2D = ({
  scope,
  units,
  contextGeometries,
  guess,
  onGuess,
  reveal,
  onSubmitRequest,
  ariaLabel,
  pinDescription,
  helpText,
  browse = false,
  maxHeight,
}: SurfaceProps) => (
  <WorldMapPicker
    units={units}
    projection={scope}
    contextGeometries={contextGeometries}
    selectedPoint={showGuessOnReveal(reveal, browse) ? guess : null}
    onSelect={onGuess}
    // The target is handed over only at reveal, so nothing in the page can give it away earlier.
    targetPoint={reveal?.targetPoint}
    revealTarget={Boolean(reveal)}
    highlightUnitId={reveal?.target.id}
    ariaLabel={`${ariaLabel} ${browse ? 'Tap a place, or move the marker with the arrow keys; plus and minus zoom.' : 'Tap to place your pin; arrow keys move it, plus and minus zoom.'}`}
    helpText={helpText}
    onSubmitRequest={onSubmitRequest}
    pinDescription={pinDescription}
    maxHeight={maxHeight}
  />
);
