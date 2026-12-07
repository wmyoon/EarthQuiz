// A bottom sheet (Phase 4): long text that used to lengthen the page (scoring rules, data notes) opens
// over it instead, and scrolls inside itself. A native modal <dialog>: focus moves in, Escape and the
// Close button shut it, and focus returns to the button that opened it.
import { ReactNode, useId, useRef } from 'react';

type Props = {
  label: ReactNode;
  title: string;
  /** Content, or a function given `close` (e.g. a list whose choice should shut the sheet). */
  children: ReactNode | ((close: () => void) => ReactNode);
  className?: string;
};

export const SheetButton = ({ label, title, children, className = 'text-button' }: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className="sheet"
        aria-labelledby={titleId}
        // A tap on the dimmed backdrop (the dialog element itself, outside its content) closes it.
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="sheet-body">
          <div className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="sheet-close" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
          {typeof children === 'function' ? children(() => dialog.current?.close()) : children}
        </div>
      </dialog>
    </>
  );
};
