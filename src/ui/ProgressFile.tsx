// Progress as a file, in Settings (B5c; WM, 10 Dec 2026, then on Results): progress stays on the device, and a
// file is the only way to keep a copy or move it to another one.
import { ChangeEvent, useState } from 'react';
import { checkMembership } from '../beta/membership';
import { policyLink } from '../beta/policy';
import { activeBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { BetaState, exportFileName, exportProgress, importProgress } from '../store/progress';

/** `onImported`: progress on this device has been replaced. */
export const ProgressFile = ({ onImported }: { onImported: () => void }) => {
  const [message, setMessage] = useState('');
  // A file for a different beta account waits here until the tester picks which key this device keeps (COR-2).
  const [clash, setClash] = useState<{ text: string; device: BetaState; file: BetaState } | null>(null);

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
    file.text().then((text) => finishImport(text));
  };

  const finishImport = (text: string, keep?: 'device' | 'file'): void => {
    setClash(null);
    const result = importProgress(text, keep);
    if (!result.ok) {
      if (result.clash) {
        setClash({ text, ...result.clash });
        setMessage('');
      } else {
        setMessage(result.error);
      }
      return;
    }
    onImported();
    setMessage('Progress imported.');
    // Beta: an old backup may hold a device key the server no longer knows; it is dropped then.
    void checkMembership();
  };
  const deviceName = clash?.device.name || 'this device’s account';
  const fileName = clash?.file.name || 'the file’s account';

  return (
    <section className="results-card" aria-labelledby="results-file">
      <h2 id="results-file">Back up your progress</h2>
      <p className="meta">Save a copy, or move it to another device. Importing replaces the progress on this device.</p>
      {/* Why a copy is worth having (WM, 17 Dec 2026). Safari deletes after 7 days of use without a visit (not for an app on the
          Home Screen); other browsers only when short of space. "Not to ask who you are", rather than "stores nothing that
          identifies you": the player name is stored, and it can be someone's own (the data policy). */}
      <p className="meta">
        Some browsers, such as Safari, can delete your progress after 7&nbsp;days without a visit.{' '}
        {BETA_ON ? (
          <>
            EarthQuiz’s{' '}
            <a href="#/beta" onClick={() => policyLink('awards')}>
              data policy
            </a>{' '}
            is not to
          </>
        ) : (
          'EarthQuiz doesn’t'
        )}{' '}
        ask who you are or keep a copy, so export one now and then to be safe.
      </p>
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
      {clash ? (
        <div role="group" aria-label="Which beta account should this device use?">
          <p className="meta">
            This file is for a different beta account. This device: {deviceName} · File: {fileName}
          </p>
          <div className="actions-row">
            <button type="button" className="button secondary" onClick={() => finishImport(clash.text, 'device')}>
              Keep {deviceName}
            </button>
            <button type="button" className="button secondary" onClick={() => finishImport(clash.text, 'file')}>
              Use {fileName}
            </button>
            <button type="button" className="button secondary" onClick={() => setClash(null)}>
              Cancel
            </button>
          </div>
          <p className="meta">
            Either way the file’s progress comes in. If you use {fileName}, {deviceName}’s scores stay on league boards; leave the beta
            first to delete them.
          </p>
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
