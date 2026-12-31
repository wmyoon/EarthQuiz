// A see-through window over the screen (WM, 11 Dec 2026): the welcome's card (.join-overlay, .join-card), as a
// modal <dialog>. A click anywhere but on a control puts it away, in the window or out of it; so does Escape.
// Used for how to play (ui/StartScreen), for leaving a round and for how leagues work.
import { ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './beta.css';

type Props = {
  /** Words, or a game's name over its title (ui/StartScreen). */
  title: ReactNode;
  /** Put away: a click elsewhere, Escape, or the foot's own button closing it. */
  onClose: () => void;
  /** The one button at the foot. */
  foot: ReactNode;
  className?: string;
  children: ReactNode;
};

/** What a click on doesn't put the window away: its controls. */
const CONTROLS = 'button, a, input, select, textarea, label, summary';

export const GlassDialog = ({ title, onClose, foot, className, children }: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    // Its title takes the focus, as in Sheet: left to the browser it goes to the text below, which Safari then outlines
    // in blue, as if a keyboard had chosen it.
    dialog.current.querySelector<HTMLElement>('.glass-body > h2')?.focus();
  }, []);
  // On the page itself, so it takes nothing from the card its button is in (alignment, heading styles).
  return createPortal(
    <dialog
      ref={dialog}
      className={`join-overlay glass-dialog${className ? ` ${className}` : ''}`}
      aria-labelledby={titleId}
      // Its own closing only. A window opened from inside this one (Pinpoint's list of regions, ui/RegionChoice) is
      // drawn on the page, not in here, but React hands its events up to this one all the same: its closing too.
      onClose={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      onClick={(event) => {
        if (!(event.target as Element).closest(CONTROLS)) dialog.current?.close();
      }}
    >
      <div className="join-card">
        {/* Focusable, so it can be scrolled from the keyboard where it doesn't fit. */}
        <div className="glass-body" tabIndex={0}>
          <h2 id={titleId} tabIndex={-1}>
            {title}
          </h2>
          {children}
        </div>
        <div className="glass-foot">{foot}</div>
      </div>
    </dialog>,
    document.body,
  );
};

/** For a foot button that just puts the window away. */
export const closeGlass = (event: { currentTarget: Element }): void => event.currentTarget.closest('dialog')?.close();
