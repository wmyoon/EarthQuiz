// The one button on a map for everything but the answer (WM's usability plan, item 9, 16 Dec 2026): which map, how a
// place is chosen on the globe, and how to use it. They were three controls in two rows under every map, which made it
// smaller. Choosing something closes the sheet: the Daily is against the clock.
import { useId } from 'react';
import { SheetButton } from '../ui/Sheet';
import { usesCoarsePointer } from './capability';

export type MapKind = 'globe' | 'flat';

type Props = {
  /** The map on show. */
  map: MapKind;
  onMap: (map: MapKind) => void;
  /** On the globe: the crosshair, or a tap or click on the place itself. */
  crosshair: boolean;
  onCrosshair: (crosshair: boolean) => void;
  /** Learn: choosing a place names it. In a round it's a pin. */
  browse: boolean;
};

const globeHelp = (crosshair: boolean, browse: boolean, touch: boolean): string => {
  const zoom = touch ? 'Pinch to zoom.' : 'Scroll to zoom.';
  if (crosshair && browse) return `Drag to turn the globe until the crosshair is on a place, then press Choose. ${zoom}`;
  if (crosshair) {
    return `Drag to turn the globe until the crosshair is on the place, then press Drop pin. Moving the globe before the pin lands calls it off. ${zoom}`;
  }
  if (browse) return `${touch ? 'Tap' : 'Click'} a place to name it. Drag to turn the globe. ${zoom}`;
  return `Click the place to drop your pin, and click again to move it. Then press Submit. Drag to turn the globe. ${zoom}`;
};

/** One choice of two: its name, then the two side by side. */
const Choice = ({ label, names, second, onPick }: { label: string; names: [string, string]; second: boolean; onPick: (second: boolean) => void }) => {
  const id = useId();
  return (
    <div className="map-option">
      <span id={id}>{label}</span>
      <div className="seg" role="group" aria-labelledby={id}>
        {names.map((name, index) => (
          <button key={name} type="button" aria-pressed={second === Boolean(index)} onClick={() => onPick(Boolean(index))}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
};

export const MapOptions = ({ map, onMap, crosshair, onCrosshair, browse }: Props) => {
  const touch = usesCoarsePointer();
  return (
    <SheetButton
      title="Map options"
      className="map-options"
      help={map === 'globe' ? 'globe' : undefined}
      label={
        <span className="map-options-face">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M1.5 5H8m4 0h2.5M1.5 11H4m4 0h6.5" />
            <circle cx="10" cy="5" r="2" />
            <circle cx="6" cy="11" r="2" />
          </svg>
          Map options
        </span>
      }
    >
      {(close) => (
        <>
          <Choice
            label="Map"
            names={['Globe', 'Flat map']}
            second={map === 'flat'}
            onPick={(flat) => {
              close();
              onMap(flat ? 'flat' : 'globe');
            }}
          />
          {/* In a round a touch screen has the crosshair only: no answers by a tap (WM, 15 Dec 2026). */}
          {map === 'globe' && (browse || !touch) ? (
            <Choice
              label={browse ? 'Choose a place with' : 'Drop your pin with'}
              names={[touch ? 'A tap' : 'A click', 'The crosshair']}
              second={crosshair}
              onPick={(on) => {
                close();
                onCrosshair(on);
              }}
            />
          ) : null}
          {map === 'globe' ? (
            <>
              <h3>How to use the globe</h3>
              <p>{globeHelp(crosshair, browse, touch)}</p>
            </>
          ) : null}
        </>
      )}
    </SheetButton>
  );
};
