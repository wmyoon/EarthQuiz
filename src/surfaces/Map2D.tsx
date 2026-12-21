// The flat map as a surface: Equal Earth for the World, Albers for China (WorldMapPicker does the work).
import { useEffect, useState } from 'react';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { appWidth } from '../ui/column';
import { useOverflowTrim } from './fitScreen';
import { showGuessOnReveal, SurfaceProps } from './types';

/** Room the round keeps around the drawing: the question above it, the help and Submit below, and any note saying
 *  why it's the flat map. Measured, so the map gets all the rest (WM, 15 Dec 2026). */
const RESERVE = 272;
const NOTE = 50;
/** The page's side padding and the map's frame. The drawing is never taller than it is wide. */
const SIDES = 26;

/** What the footer says in a round: two short lines, so the map keeps the room (WM, 15 Dec 2026). */
const pinHelp = (placed: boolean): string => {
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (placed) return touch ? 'Tap again to move your pin, then Submit.' : 'Click again to move your pin, then Submit.';
  return touch ? 'Tap the place to drop your pin. Pinch to zoom.' : 'Click the place to drop your pin. Ctrl+scroll to zoom.';
};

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
  onSkip,
  ariaLabel,
  pinDescription,
  helpText,
  browse = false,
  maxHeight,
  capitals,
  hasNote = false,
}: SurfaceProps & { hasNote?: boolean }) => {
  const screenH = useScreenHeight();
  // Less any overflow a two-line question causes (fitScreen.ts); held still once the answer shows.
  const phoneFill = !browse && !maxHeight && appWidth() <= 600;
  const trim = useOverflowTrim(phoneFill && !reveal);
  // On a phone the flat map takes the height the screen has to spare, like the globe (WM, 7 Dec 2026).
  // Learn hands over the height it has free (maxHeight): the map fills all of it (WM, 9 Dec 2026).
  const fillHeight = browse && maxHeight ? maxHeight : phoneFill ? Math.min(560, appWidth() - SIDES, screenH - RESERVE - (hasNote ? NOTE : 0)) - trim : undefined;
  return (
  <>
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
    ariaLabel={`${ariaLabel} ${browse ? 'Tap a place, or move the marker with the arrow keys; plus and minus zoom.' : 'Tap to place your pin; arrow keys move it, plus and minus zoom, Enter submits.'}`}
    helpText={browse || reveal ? helpText : pinHelp(Boolean(guess))}
    onSubmitRequest={onSubmitRequest}
    pinDescription={pinDescription}
    maxHeight={maxHeight}
    fillHeight={fillHeight}
    capitals={capitals}
    coveredBy={browse ? undefined : '.answer-dock'}
  />
  {browse ? null : (
    // Where the globe has Drop pin. Kept in place (hidden) once the answer is in, so nothing moves.
    <div className="globe-controls">
      {onSkip ? (
        <button type="button" className="button secondary skip" style={reveal ? { visibility: 'hidden' } : undefined} onClick={onSkip}>
          Skip
        </button>
      ) : null}
      <button type="button" className="button primary drop-pin" style={reveal ? { visibility: 'hidden' } : undefined} onClick={onSubmitRequest}>
        Submit
      </button>
    </div>
  )}
  </>
  );
};
