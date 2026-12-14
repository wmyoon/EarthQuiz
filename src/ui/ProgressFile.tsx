// Progress as a file, at the bottom of Results (B5c; WM, 10 Dec 2026): progress stays on the device, and a
// file is the only way to keep a copy or move it to another one.
import { ChangeEvent, useState } from 'react';
import { checkMembership } from '../beta/membership';
import { activeBeta } from '../beta/state';
import { clearProgress, exportFileName, exportProgress, importProgress } from '../store/progress';
import type { GeoScope } from '../types';

/**
 * `onImported`: progress on this device has been replaced. `reset`: the map whose progress the Reset button
 * clears, if it has any (moved here from Classic's start page, which has gone: WM, 13 Dec 2026).
 */
export const ProgressFile = ({ onImported, reset }: { onImported: () => void; reset?: GeoScope }) => {
  const [message, setMessage] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const resetName = reset === 'china' ? 'China' : 'World';

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('Progress exported.');
  };

  const upload = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    file.text().then((text) => {
      const result = importProgress(text);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      onImported();
      setMessage('Progress imported.');
      // Beta: an old backup may hold a device key the server no longer knows; it is dropped then.
      void checkMembership();
    });
  };

  return (
    <section className="results-card" aria-labelledby="results-file">
      <h2 id="results-file">Back up your progress</h2>
      <p className="meta">Save a copy, or move it to another device. Importing replaces the progress on this device.</p>
      {/* The file holds the beta key, so it can move a player to another device; it can also let anyone use
          their account (audit S-02, 13 Dec 2026). */}
      {activeBeta() ? <p className="meta file-key">The file also holds your beta key, which lets anyone with it play as you. Keep it to yourself.</p> : null}
      <div className="mini-buttons">
        <button type="button" className="mini-button" onClick={download}>
          Export progress
        </button>
        <label className="mini-button">
          Import progress
          <input type="file" accept="application/json,.json" className="sr-only" onChange={upload} />
        </label>
        {reset && !confirmReset ? (
          <button type="button" className="mini-button" onClick={() => setConfirmReset(true)}>
            Reset {resetName} progress
          </button>
        ) : null}
      </div>
      {reset && confirmReset ? (
        <div className="actions-row" role="group" aria-label={`Reset ${resetName} progress?`}>
          <button
            type="button"
            className="button secondary danger"
            onClick={() => {
              clearProgress(reset);
              setConfirmReset(false);
              setMessage(`${resetName} progress reset.`);
              onImported();
            }}
          >
            Yes, reset
          </button>
          <button type="button" className="button secondary" onClick={() => setConfirmReset(false)}>
            Cancel
          </button>
        </div>
      ) : null}
      {message ? (
        <p className="file-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
};
