// The flat map as a surface: Equal Earth for the World, Albers for China (WorldMapPicker does the work).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { appWidth } from '../ui/column';
import { useRoom } from './fitScreen';
import { showGuessOnReveal, SurfaceProps } from './types';

/** Until the room is measured (fitScreen.ts): what the round keeps around the drawing, the question above it, the help
 *  and Submit below, and any note saying why it's the flat map. */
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
  borderless = false,
  guess,
  onGuess,
  reveal,
  onSubmitRequest,
  onReady,
  onSkip,
  actionsHost,
  ariaLabel,
  pinDescription,
  helpText,
  browse = false,
  maxHeight,
  capitals,
  hasNote = false,
}: SurfaceProps & { hasNote?: boolean }) => {
  const screenH = useScreenHeight();
  // The flat map is drawn with the page: a pin can go down at once.
  useEffect(() => onReady?.(), [onReady]);
  // In a round the flat map takes the height the screen has to spare, like the globe (WM, 7 Dec 2026): what is left
  // between the question and the button at the foot, measured (fitScreen.ts), so the map gets all the rest (WM,
  // 15 Dec 2026) and a second line of question takes it from the map, not the page. Held still once the answer shows.
  // Learn hands over the height it has free (maxHeight): the map fills all of it (WM, 9 Dec 2026).
  const phoneFill = !browse && !maxHeight;
  const room = useRoom('.world-map', phoneFill && !reveal);
  const fillHeight = browse && maxHeight ? maxHeight : phoneFill ? Math.min(560, appWidth() - SIDES, room ?? screenH - RESERVE - (hasNote ? NOTE : 0)) : undefined;
  return (
  <>
  <WorldMapPicker
    units={units}
    projection={scope}
    contextGeometries={contextGeometries}
    borderless={borderless && !reveal}
    selectedPoint={showGuessOnReveal(reveal, browse) ? guess : null}
    onSelect={(point, _via, fingerKm) => onGuess(point, fingerKm)}
    ringsOnLand={browse}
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
    coveredBy={browse ? undefined : '.feedback-slot'}
  />
  {/* Skip and Submit, at the foot of the question where the globe has Drop pin (actionsHost). */}
  {browse || reveal || !actionsHost
    ? null
    : createPortal(
        <>
          {onSkip ? (
            <button type="button" className="button secondary skip" onClick={onSkip}>
              Skip
            </button>
          ) : null}
          <button type="button" className="button primary drop-pin" onClick={onSubmitRequest}>
            Submit
          </button>
        </>,
        actionsHost,
      )}
  </>
  );
};
