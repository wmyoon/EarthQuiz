// The tester's name, changed in a window of its own (Settings). The server's rules apply: one change a day, and the
// first after joining is free (WM, 16 Dec 2026: the name they were offered may have been taken by mistake).
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { activeBeta } from '../beta/state';
import { loadBeta, saveBeta } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { NameFields, useNamePick } from './NameChoice';
import './beta.css';

export const ChangeName = ({ name }: { name: string }) => {
  const [open, setOpen] = useState(false);
  const pick = useNamePick(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const beta = activeBeta();
    if (!beta) return;
    const choice = pick.value();
    if (choice.name === name) {
      setOpen(false); // nothing to change
      return;
    }
    setBusy(true);
    setError('');
    try {
      const me = await api.rename(beta.key, choice.name, choice.kind);
      saveBeta({ ...(loadBeta() ?? beta), name: me.name, nameKind: me.nameKind });
      setDone(`Your name is now ${me.name}.`);
      setOpen(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* One verb to a button in Settings (WM, 26 Dec 2026): the row beside it says what is changed. */}
      <button
        type="button"
        className="mini-button"
        aria-label="Change name"
        onClick={() => {
          pick.reset(name);
          setError('');
          setDone('');
          setOpen(true);
        }}
      >
        Change
      </button>
      {done ? (
        <span className="sr-only" role="status">
          {done}
        </span>
      ) : null}
      <BetaSheet open={open} title="Change your name" onClose={() => setOpen(false)}>
        <form className="beta-form" onSubmit={(event) => void save(event)}>
          <p>You can change your name once a day. The first change after you join doesn’t count.</p>
          <NameFields pick={pick} />
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row side-by-side">
            <button type="submit" className="button primary" disabled={busy} data-autofocus>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="button secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </BetaSheet>
    </>
  );
};
