// Progress as a file, at the bottom of Results (B5c; WM, 10 Dec 2026): progress stays on the device, and a
// file is the only way to keep a copy or move it to another one.
import { ChangeEvent, useState } from 'react';
import { checkMembership } from '../beta/membership';
import { activeBeta } from '../beta/state';
import { exportFileName, exportProgress, importProgress } from '../store/progress';

/** `onImported`: progress on this device has been replaced. */
export const ProgressFile = ({ onImported }: { onImported: () => void }) => {
  const [message, setMessage] = useState('');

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
      </div>
      {message ? (
        <p className="file-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
};
