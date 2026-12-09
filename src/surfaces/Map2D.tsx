// The flat map as a surface: Equal Earth for the World, Albers for China (WorldMapPicker does the work).
import { useEffect, useState } from 'react';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { appWidth } from '../ui/column';
import { useOverflowTrim } from './fitScreen';
import { showGuessOnReveal, SurfaceProps } from './types';

/** Room the round keeps around the drawing: the question above it, the help, note and Quit below. It matches
 *  the globe's reserve (315 px) plus the flat map's taller footer, so both surfaces fill the same space. */
const RESERVE = 368;

const useScreenHeight = (): number => {
  const read = (): number => window.visualViewport?.height ?? window.innerHeight;
  const [height, setHeight] = useState(read);
  useEffect(() => {
    const onResize = (): void => setHeight(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return height;
};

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
}: SurfaceProps) => {
  const screenH = useScreenHeight();
  // Less any overflow a two-line question causes (fitScreen.ts); held still once the answer shows.
  const phoneFill = !browse && !maxHeight && appWidth() <= 600;
  const trim = useOverflowTrim(phoneFill && !reveal);
  // On a phone the flat map takes the height the screen has to spare, like the globe (WM, 7 Dec 2026).
  // Learn hands over the height it has free (maxHeight): the map fills all of it (WM, 9 Dec 2026).
  const fillHeight = browse && maxHeight ? maxHeight : phoneFill ? Math.min(560, screenH - RESERVE - trim) : undefined;
  return (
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
    fillHeight={fillHeight}
  />
  );
};
