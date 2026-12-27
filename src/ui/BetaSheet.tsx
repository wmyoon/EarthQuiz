// A bottom sheet opened by the screen rather than by its own button (Post my score's name and result,
// Leave the beta's confirmation, and others). Same look and behaviour as ui/Sheet: a native modal <dialog>, Escape
// and Close shut it, and focus returns to where it was.
import { ReactNode, useEffect, useId, useRef } from "react";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Hide the Close button (a confirmation has its own buttons). */
  noClose?: boolean;
  role?: "dialog" | "alertdialog";
  /** A step that must be answered: Escape and a tap outside don't close it. */
  required?: boolean;
};

export const BetaSheet = ({
  open,
  title,
  onClose,
  children,
  noClose,
  role,
  required,
}: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="sheet beta-sheet"
      role={role}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (required) event.preventDefault(); // a required step: Escape doesn't dismiss it
      }}
      onClose={() => {
        if (required && open) {
          dialog.current?.showModal(); // closed anyway (e.g. a second Escape): it stays until answered
          return;
        }
        if (opener.current instanceof HTMLElement && opener.current.isConnected)
          opener.current.focus();
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current && !required)
          dialog.current?.close();
      }}
    >
      {open ? (
        <div className="sheet-body">
          <div className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            {noClose ? null : (
              <button
                type="button"
                className="sheet-close"
                onClick={() => dialog.current?.close()}
              >
                Close
              </button>
            )}
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
};
