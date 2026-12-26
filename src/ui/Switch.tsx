/**
 * On or off, changed at once: the switch of a phone's own settings (WM, 26 Dec 2026), drawn in shell.css. `label`: what
 * it switches, for a screen reader; the words beside it say so to everyone else.
 */
export const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
    <span className="switch-knob" />
  </button>
);
