// Pinpoint's region (WM, 30 Dec 2026): one row under the difficulties, in the window before a round and in the list
// Pinpoint's row opens on Games, and the list that row opens. The row says "Region" and the one chosen; the list has
// every region of the map, the whole map first, and one button, "Done", as a game's list of difficulties has on Games.
// All seven on show in the window itself would fit no phone: the row keeps the window to one screen.
import { type Ref, useEffect, useId, useRef } from 'react';
import { closeGlass, GlassDialog } from './GlassDialog';

/** Over the row's value and over the list. */
export const REGION = 'Region';

/**
 * The row: "Region", and the one chosen at its end. A press opens the list. `onOpen` is told whether the keyboard
 * pressed it (a click with no pointer behind it), which says where the focus belongs once the list is put away.
 */
export const RegionRow = ({ value, onOpen, buttonRef }: { value: string; onOpen: (keyed: boolean) => void; buttonRef?: Ref<HTMLButtonElement> }) => (
  <button type="button" className="region-pick" aria-haspopup="dialog" ref={buttonRef} onClick={(event) => onOpen(event.detail === 0)}>
    {/* The space is for whoever hears the button's name, "Region Europe"; the row sets the two apart for the eye. */}
    <span className="region-pick-label">{REGION}</span>{' '}
    <span className="region-pick-value">
      {value}
      <span className="region-pick-mark" aria-hidden="true">
        ▾
      </span>
    </span>
  </button>
);

/** One region in the list. `playable`: whether the difficulty chosen has a round's worth of places in it. */
export type RegionChoiceOption = { id: string; label: string; playable: boolean };
type Props = {
  /** The game's name, over the list's title. */
  game: string;
  options: RegionChoiceOption[];
  value: string;
  /** Said beside a region that can't be played at this difficulty, in place of a press. */
  off: string;
  onChange: (id: string) => void;
  onClose: () => void;
  /** The focus starts on the region chosen, not on the title: for a list drawn again after a choice made from the keyboard. */
  onChosen?: boolean;
};

/**
 * Where the focus goes once the list is put away. Opened from the keyboard: back to its row, which the browser does
 * by itself unless the row is a new one (a change of region draws the window before a round again). Opened by a mouse,
 * the browser puts it back on the row too, and there it stays. Safari on an iPhone, where a tap gives a button no
 * focus, puts it on the part of the window that scrolls instead and outlines that in blue, as if a keyboard had chosen
 * it: it then goes to the window's title, where it was when the window opened.
 */
export const focusAfterRegions = (row: HTMLElement | null, keyed: boolean): void => {
  if (keyed) row?.focus();
  else if (document.activeElement !== row) row?.closest('dialog')?.querySelector<HTMLElement>('.glass-body > h2')?.focus();
};

export const RegionDialog = ({ game, options, value, off, onChange, onClose, onChosen = false }: Props) => {
  const id = useId();
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (onChosen) list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }, [onChosen]);
  return (
    // This window may be opened from inside another (the one before a round). It is drawn on the page itself, but
    // React hands its clicks up to whatever it was opened from, where a click outside a control puts a window away.
    // Stopped here, in an element that takes no room.
    <span hidden onClick={(event) => event.stopPropagation()}>
      <GlassDialog
        title={
          <>
            <span className="how-game">{game}</span> {REGION}
          </>
        }
        className="daily-intro game-intro-dialog difficulty-dialog region-dialog"
        onClose={onClose}
        foot={
          <button type="button" className="button primary" onClick={closeGlass}>
            Done
          </button>
        }
      >
        <section className="intro-setup">
          <div className="level-list region-list" role="group" aria-label={REGION} ref={list}>
            {options.map((option) => (
              <div key={option.id} className={option.playable ? 'level-row' : 'level-row region-off'}>
                <button
                  type="button"
                  className="level-name"
                  aria-pressed={option.id === value}
                  aria-describedby={option.playable ? undefined : `${id}-${option.id}`}
                  // Not `disabled`: it can still be reached, and says why it can't be pressed.
                  aria-disabled={option.playable ? undefined : true}
                  onClick={() => (option.playable ? onChange(option.id) : undefined)}
                >
                  {option.label}
                </button>
                {option.playable ? null : (
                  <span className="level-asks" id={`${id}-${option.id}`}>
                    {off}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      </GlassDialog>
    </span>
  );
};
