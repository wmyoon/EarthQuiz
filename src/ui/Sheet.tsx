// A bottom sheet (Phase 4): long text that used to lengthen the page (scoring rules, data notes) opens
// over it instead, and scrolls inside itself. A native modal <dialog>: focus moves in, Escape and the
// Close button shut it, and focus returns to the button that opened it. Its content is rendered only
// while it's open, so a closed sheet adds nothing to the page (no hidden duplicates of visible text).
import { ReactNode, useEffect, useId, useRef, useState } from 'react';

type Props = {
  label: ReactNode;
  title: string;
  /** Content, or a function given `close` (e.g. a list whose choice should shut the sheet). */
  children: ReactNode | ((close: () => void) => ReactNode);
  className?: string;
};

export const SheetButton = ({ label, title, children, className = 'text-button' }: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);
  const close = (): void => dialog.current?.close();
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className="sheet"
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        // A tap on the dimmed backdrop (the dialog element itself, outside its content) closes it.
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
      >
        {open ? (
          <div className="sheet-body">
            <div className="sheet-head">
              <h2 id={titleId}>{title}</h2>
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
