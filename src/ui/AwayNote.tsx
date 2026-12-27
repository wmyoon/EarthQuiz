/**
 * The short line that says why the question changed (WM, 20 Dec 2026). Always mounted, so a screen reader
 * announces it when its words arrive; with none it takes no room (styles/question.css).
 */
export const AwayNote = ({ children }: { children?: string | null }) => (
  <p className="away-note" role="status">
    {children}
  </p>
);
