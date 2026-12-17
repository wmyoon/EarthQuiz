// Progress as a file, in Settings (B5c; WM, 10 Dec 2026, then on Results): progress stays on the device, and a
// file is the only way to keep a copy or move it to another one.
import { ChangeEvent, useState } from 'react';
import { errorMessage } from '../api/client';
import type { Me } from '../api/contract';
import { checkMembership, findAccount, importWithItsName } from '../beta/membership';
import { policyLink } from '../beta/policy';
import { activeBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { BetaState, exportFileName, exportProgress, importProgress, loadBeta } from '../store/progress';
import './beta.css';

/**
 * A file for a different beta account, waiting until the tester picks one (COR-2). `account` is the file's as the server
 * has it now: null when it has gone, so only its name can be used; undefined when there was no answer.
 */
type Clash = { text: string; device: BetaState; file: BetaState; account: Me | null | undefined };

/** How long the question waits for the server: keeping this device's account needs no connection. */
const ASK_FOR_MS = 5000;

/** `onImported`: progress on this device has been replaced. */
export const ProgressFile = ({ onImported }: { onImported: () => void }) => {
  const [message, setMessage] = useState('');
  const [clash, setClash] = useState<Clash | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false); // the server, about the file's account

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

  const imported = (note = ''): void => {
    setClash(null);
    onImported();
    setMessage(`Progress imported.${note}`);
  };

  const finishImport = (text: string, keep?: 'device'): void => {
    setClash(null);
    const result = importProgress(text, keep);
    if (result.ok) {
      imported();
      void checkMembership();
    } else if (result.clash) {
      void ask(text, result.clash);
    } else {
      setMessage(result.error);
    }
  };

  /** Which account, or only which name: that depends on whether the server still has the file's account, so it's asked first. */
  const ask = async (text: string, { device, file }: { device: BetaState; file: BetaState }): Promise<void> => {
    setError('');
    setMessage('Checking the file…');
    setAsking(true);
    const account = await Promise.race([
      findAccount(file.key ?? '').catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(resolve, ASK_FOR_MS)),
    ]);
    setAsking(false);
    setMessage('');
    if (account === null && (!file.name || file.name === device.name)) finishImport(text, 'device'); // nothing to choose between
    else setClash({ text, device, file, account });
  };

  const takeFileName = async ({ text, device, file }: Clash): Promise<void> => {
    setError('');
    setAsking(true);
    try {
      await importWithItsName(text, file);
      const name = loadBeta()?.name;
      imported(name === device.name ? '' : ` Your name is now ${name}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAsking(false);
    }
  };

  const gone = clash?.account === null;
  const names = [clash?.device.name, clash?.account?.name ?? clash?.file.name];
  const alike = names[0] === names[1]; // joined again under the same name: the accounts are told apart by where they are
  const deviceName = (!alike && names[0]) || 'this device’s account';
  const fileName = (!alike && names[1]) || 'the file’s account';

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
          <input type="file" accept="application/json,.json" className="sr-only" onChange={upload} disabled={asking} />
        </label>
      </div>
      {clash ? (
        <div role="group" aria-label={gone ? 'Which player name should this device use?' : 'Which beta account should this device use?'}>
          <p className="meta">
            {gone
              ? 'EarthQuiz can’t find the beta account in this file, but you can still use its name.'
              : `This file is for a different beta account${alike ? `, also called ${names[0]}` : ''}.`}
            {alike ? null : ` This device: ${deviceName} · File: ${fileName}`}
          </p>
          <div className="actions-row">
            <button type="button" className="button secondary" disabled={asking} onClick={() => finishImport(clash.text, 'device')}>
              Keep {deviceName}
            </button>
            <button type="button" className="button secondary" disabled={asking} onClick={() => void takeFileName(clash)}>
              {asking ? 'Importing…' : `Use ${fileName}`}
            </button>
            <button type="button" className="button secondary" disabled={asking} onClick={() => setClash(null)}>
              Cancel
            </button>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <p className="meta">
            {gone
              ? 'Either way the file’s progress comes in, and you stay in your leagues.'
              : `Either way the file’s progress comes in. If you use ${fileName}, the scores of ${deviceName} stay on league boards; leave the beta first to delete them.`}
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
