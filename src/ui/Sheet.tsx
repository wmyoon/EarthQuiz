// A bottom sheet (Phase 4): long text that used to lengthen the page (scoring rules, data notes) opens
// over it instead, and scrolls inside itself. A native modal <dialog>: focus moves in, Escape and the
// Close button shut it, and focus returns to the button that opened it. Its content is rendered only
// while it's open, so a closed sheet adds nothing to the page (no hidden duplicates of visible text).
import { ReactNode, Ref, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { HelpPage } from '../api/contract';
import { recordOpen } from '../beta/records';

type Props = {
  label: ReactNode;
  title: string;
  /** Content, or a function given `close` (e.g. a list whose choice should shut the sheet). */
  children: ReactNode | ((close: () => void) => ReactNode);
  className?: string;
  /** A help panel: opening it is one of the beta's records of play (joined testers only). */
  help?: HelpPage;
  /** Extra class for the dialog (e.g. the answer's window, NamePicker). */
  dialogClassName?: string;
  /** Called once the sheet has closed. */
  onClosed?: () => void;
  /** Opens the sheet: its own button is still rendered, this lets the caller label it. */
  buttonProps?: Record<string, unknown>;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Open as the page opens, as if its button had been tapped (a result opened on one of its answers). */
  startOpen?: boolean;
};

export const SheetButton = ({ label, title, children, className = 'text-button', help, dialogClassName, onClosed, buttonProps, buttonRef, startOpen = false }: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(startOpen);
  const titleId = useId();
  useEffect(() => {
    if (!open || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    // Opened with the page and not by a tap: its title takes the focus, and is what a screen reader then reads. Left
    // to the browser the focus goes to Close, which Safari then outlines as if a keyboard had chosen it.
    if (startOpen) dialog.current.querySelector<HTMLElement>('.sheet-head h2')?.focus();
  }, [open, startOpen]);
  // The content goes at once, not on the close event: Chromium sends that only with the next frame, and till then the
  // closed sheet still held it, out of sight (Silhouette's test found its outline twice, 21 Dec 2026).
  const close = (): void => {
    dialog.current?.close();
    setOpen(false);
  };
  // Opened inside the tap itself (flushSync, then showModal and focus), so iOS raises the keyboard for
  // a field marked data-autofocus: it only does that for focus moved during the user's gesture.
  const openNow = (): void => {
    flushSync(() => setOpen(true));
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    el?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    if (help) recordOpen(help);
  };
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" ref={buttonRef} {...buttonProps} onClick={openNow}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className={dialogClassName ? `sheet ${dialogClassName}` : 'sheet'}
        aria-labelledby={titleId}
        onClose={() => {
          // The close event comes a moment after close(): if the sheet was opened again meanwhile, keep it.
          if (dialog.current?.open) return;
          setOpen(false);
          onClosed?.();
        }}
        // A tap on the dimmed backdrop (the dialog element itself, outside its content) closes it.
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
      >
        {open ? (
          <div className="sheet-body">
            <div className="sheet-head">
              <h2 id={titleId} tabIndex={startOpen ? -1 : undefined}>
                {title}
              </h2>
              <button type="button" className="sheet-close" onClick={close}>
                Close
              </button>
            </div>
            {typeof children === 'function' ? children(close) : children}
          </div>
        ) : null}
      </dialog>
    </>
  );
};
