// Progress as a file, in Settings (B5c; WM, 10 Dec 2026, then on Results): progress stays on the device, and a
// file is the only way to keep a copy or move it to another one. Two rows, Export and Import, each with what it last
// said in its own row; what Import has to ask first, it asks in a window (WM, 26 Dec 2026).
import { ChangeEvent, useState } from 'react';
import { errorMessage, OFFLINE_MESSAGE } from '../api/client';
import { checkMembership, findAccount, importWithItsName, lessProgressNote, playHere, switchToFileAccount } from '../beta/membership';
import { policyLink } from '../beta/policy';
import { recordPress } from '../beta/records';
import { activeBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { BetaState, exportFileName, exportProgress, importProgress, loadBeta, parseProgressFile, saveBeta } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { ImportedNote } from './ImportedNote';
import { Setting } from './SettingRow';
import './beta.css';

/**
 * A file whose account the server no longer has, with a name that isn't this device's, waiting until the tester picks
 * one (COR-2). Only the name can be used: the device keeps its own account and leagues.
 */
type Clash = { text: string; device: BetaState; file: BetaState; less: string | null };

/** Something to agree to before the file comes in: the lines to read, and what Import then does. */
type Confirm = { lines: string[]; run: () => Promise<void> };

/** What was just done, said in the row it was done in. */
type Said = { row: 'export' | 'import'; text: string };

/** How long the question waits for the server. */
const ASK_FOR_MS = 5000;

/** `onImported`: progress on this device has been replaced. */
export const ProgressFile = ({ onImported }: { onImported: () => void }) => {
  const [said, setSaid] = useState<Said | null>(null);
  /** What Import says in its row; nothing, to clear it. */
  const setMessage = (text: string): void => setSaid(text ? { row: 'import', text } : null);
  const [clash, setClash] = useState<Clash | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false); // the server, about the file's account
  const [taken, setTaken] = useState(false); // a file's account has just moved to this copy (ui/ImportedNote.tsx)

  const download = (): void => {
    recordPress('export');
    const url = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    // From now on this copy asks, each time it opens, whether the file has been imported somewhere else (accountCheck.ts).
    const beta = loadBeta();
    if (beta?.key && !beta.exported) saveBeta({ ...beta, exported: true });
    setSaid({ row: 'export', text: 'Progress exported.' });
  };

  const upload = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    file.text().then((text) => void start(text));
  };

  const imported = (note = ''): void => {
    setClash(null);
    setConfirm(null);
    setError('');
    recordPress('import');
    onImported();
    setMessage(`Progress imported.${note}`);
  };

  /**
   * The file's progress over this device's, which keeps its own account. `own`: the file is for that same account, so
   * the progress now here is what is played from now on, and this copy takes the account (one copy plays,
   * beta/moved.ts): another copy of it then says to play here. Phones that had two copies before 27 Dec 2026, when an
   * import left both playing, are put right by this. Like the check it stands in for, it is tried once: with no
   * connection the import still stands and nothing else changes.
   */
  const bringIn = async (text: string, own = false): Promise<void> => {
    const result = importProgress(text, 'device');
    if (!result.ok) return setMessage(result.error);
    imported();
    void (own ? playHere() : checkMembership()).catch(() => undefined);
  };

  /** Runs `step`, showing why if it fails (nothing has changed then). */
  const attempt = async (step: () => Promise<void>): Promise<void> => {
    setError('');
    setAsking(true);
    try {
      await step();
    } catch (e) {
      setMessage('');
      setError(errorMessage(e));
    } finally {
      setAsking(false);
    }
  };

  /**
   * A file was chosen. Nothing is asked unless something would be lost or changed that the player can see (WM, 18 Dec
   * 2026): a file for another account the server has simply moves this device to it, as on the welcome, unless the
   * player's name would change; a file with less progress than this device says so first.
   */
  const start = async (text: string): Promise<void> => {
    setClash(null);
    setConfirm(null);
    setError('');
    const parsed = parseProgressFile(text);
    if (!parsed.ok) return setMessage(parsed.error);
    const less = lessProgressNote(text);
    const device = loadBeta();
    const file = parsed.store.beta;
    const fileKey = file?.key;
    if (!device?.key || !file || !fileKey || fileKey === device.key) {
      const own = Boolean(device?.key) && fileKey === device?.key;
      if (less) return setConfirm({ lines: [less], run: () => bringIn(text, own) });
      return bringIn(text, own);
    }
    // Another account's file: what happens depends on whether the server still has that account.
    setMessage('Checking the file…');
    setAsking(true);
    const account = await Promise.race([
      findAccount(fileKey).catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(resolve, ASK_FOR_MS)),
    ]);
    setAsking(false);
    setMessage('');
    if (account === undefined) return setError(OFFLINE_MESSAGE);
    if (account === null) {
      if (file.name && file.name !== device.name) {
        if (device.name) return setClash({ text, device, file, less });
        // This device has no name yet (WM, 20 Dec 2026: none is chosen on joining), so the file's is simply used.
        const take = (): Promise<void> => takeFileName({ text, device, file, less });
        return less ? setConfirm({ lines: [less], run: take }) : take();
      }
      if (less) return setConfirm({ lines: [less], run: () => bringIn(text) });
      return bringIn(text); // the same name, or none: nothing to choose
    }
    const change = async (): Promise<void> => {
      const { missed, pending } = await switchToFileAccount(text, { ...file, key: fileKey }, account);
      const name = account.name === device.name || !account.name ? '' : ` Your name is now ${account.name}.`;
      const leagues = pending
        ? ' The leagues of this device’s old account will be added the next time EarthQuiz opens with a connection.'
        : missed.length
          ? ` These leagues couldn’t be joined: ${missed.join(', ')}.`
          : '';
      imported(`${name}${leagues}`);
      setTaken(true);
    };
    const lines = [
      // The same name: one player to anyone who looks, so there's nothing to ask (WM, 18 Dec 2026).
      account.name === device.name
        ? null
        : `This file is for ${account.name ? `the beta account ${account.name}` : 'another beta account'}. This device will switch to it and keep the leagues of both. ${device.name || 'This device’s account'} and its posted scores will be deleted.`,
      less,
    ].filter((line): line is string => line !== null);
    if (lines.length) return setConfirm({ lines, run: change });
    setMessage('Importing…');
    return attempt(change);
  };

  const takeFileName = ({ text, device, file }: Clash): Promise<void> =>
    attempt(async () => {
      await importWithItsName(text, file);
      const name = loadBeta()?.name;
      imported(name === device.name || !name ? '' : ` Your name is now ${name}.`);
    });

  const deviceName = clash?.device.name || 'this device’s account';
  const fileName = clash?.file.name || 'the file’s account';

  /** Put away without importing: the device is as it was. */
  const cancel = (): void => {
    if (asking) return;
    setConfirm(null);
    setClash(null);
    setError('');
  };
  // A window is open: what goes wrong is said in it. While the file comes in, neither window can be put away.
  const asked = confirm !== null || clash !== null;
  const failed = error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

  return (
    <section className="group" aria-labelledby="results-file">
      <h2 className="group-label" id="results-file">
        Back up your progress
      </h2>
      <div className="results-card settings-card">
        <Setting
          name="Export progress"
          about={
            <>
              <p className="meta">Save a copy, or move it to another device.</p>
              {said?.row === 'export' ? (
                <p className="setting-done file-message" role="status">
                  {said.text}
                </p>
              ) : null}
            </>
          }
        >
          <button type="button" className="mini-button" aria-label="Export progress" onClick={download}>
            Export
          </button>
        </Setting>
        {/* The file holds the beta key, so it can move a player to another device; it can also let anyone use
            their account (audit S-02, 13 Dec 2026). Under Export, the row it is about. */}
        {activeBeta() ? <p className="row-note file-key">The file also holds your beta key, which lets anyone with it play as you. Keep it to yourself.</p> : null}
        <Setting
          name="Import progress"
          about={
            <>
              <p className="meta">Replaces the progress on this device.</p>
              {said?.row === 'import' ? (
                <p className="setting-done file-message" role="status">
                  {said.text}
                </p>
              ) : null}
              {asked ? null : failed}
            </>
          }
        >
          <label className="mini-button">
            Import
            <input type="file" accept="application/json,.json" className="sr-only" aria-label="Import progress" onChange={upload} disabled={asking} />
          </label>
        </Setting>
      </div>
      {/* Why a copy is worth having (WM, 17 Dec 2026), as a note under the card. Safari deletes after 7 days of use without
          a visit (not for an app on the Home Screen); other browsers only when short of space. "Not to ask who you are",
          rather than "stores nothing that identifies you": the player name is stored, and it can be someone's own (the
          data policy). "Of your progress" since 26 Dec 2026: a copy of what? */}
      <div className="group-note">
        <p>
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
          ask who you are or keep a copy of your progress, so export one now and then to be safe.
        </p>
      </div>
      <ImportedNote open={taken} onClose={() => setTaken(false)} />
      <BetaSheet open={confirm !== null} title="Import this file?" onClose={cancel} noClose role="alertdialog" required={asking}>
        {confirm?.lines.map((line) => <p key={line}>{line}</p>)}
        {failed}
        <div className="actions-row side-by-side">
          <button type="button" className="button primary" disabled={asking} onClick={() => confirm && void attempt(confirm.run)}>
            {asking ? 'Importing…' : 'Import'}
          </button>
          <button type="button" className="button secondary" data-autofocus disabled={asking} onClick={cancel}>
            Cancel
          </button>
        </div>
      </BetaSheet>
      <BetaSheet open={clash !== null} title="Which player name should this device use?" onClose={cancel} noClose role="alertdialog" required={asking}>
        <p>
          EarthQuiz can’t find the beta account in this file, but you can still use its name. This device: {deviceName} · File: {fileName}
        </p>
        {clash?.less ? <p>{clash.less}</p> : null}
        <p>Either way the file’s progress comes in, and you stay in your leagues.</p>
        {failed}
        <div className="actions-row">
          <button type="button" className="button secondary" disabled={asking} onClick={() => clash && void bringIn(clash.text)}>
            Keep {deviceName}
          </button>
          <button type="button" className="button secondary" disabled={asking} onClick={() => clash && void takeFileName(clash)}>
            {asking ? 'Importing…' : `Use ${fileName}`}
          </button>
          <button type="button" className="button secondary" data-autofocus disabled={asking} onClick={cancel}>
            Cancel
          </button>
        </div>
      </BetaSheet>
    </section>
  );
};
