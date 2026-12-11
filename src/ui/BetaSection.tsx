// The beta test's part of Achievements: the tester's name (and changing it), the detail page, and a "leave
// the beta test" link in the note below (WM, 9 Dec 2026: a link, not a button). Nobody gets here without
// joining (Root's welcome stands over everything), so there is no Join here.
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { madeUpName } from '../api/names';
import { Route } from '../app/router';
import { policyLink } from '../beta/policy';
import { activeBeta, betaStatus, LATER_KEY, useBeta } from '../beta/state';
import { boardWords } from '../beta/text';
import { GeoScope } from '../types';
import { loadBeta, saveBeta } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { LeagueHelp } from './LeagueHelp';
import { LeaveBeta } from './LeaveBeta';
import { NameGate } from './NameGate';
import './beta.css';

type Props = { scope: GeoScope; onNavigate: (route: Route) => void };

const ChangeName = ({ name }: { name: string }) => {
  const [open, setOpen] = useState(false);
  const [suggested, setSuggested] = useState('');
  const [own, setOwn] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const beta = activeBeta();
    if (!beta) return;
    setBusy(true);
    setError('');
    try {
      const me = await api.rename(beta.key, typing ? own.trim() : suggested, typing ? 'own' : 'madeup');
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
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setSuggested(madeUpName());
          setOwn('');
          setTyping(false);
          setError('');
          setDone('');
          setOpen(true);
        }}
      >
        Change name
      </button>
      {done ? (
        <span className="sr-only" role="status">
          {done}
        </span>
      ) : null}
      <BetaSheet open={open} title="Change your name" onClose={() => setOpen(false)}>
        <form className="beta-form" onSubmit={(event) => void save(event)}>
          <p>
            Now: <strong>{name}</strong>. Names can change once a day.
          </p>
          {typing ? (
            <label className="field">
              <span>Your own name</span>
              <input
                type="text"
                value={own}
                onChange={(event) => setOwn(event.target.value)}
                minLength={2}
                maxLength={20}
                autoComplete="nickname"
                data-autofocus
                required
              />
              <span className="meta">2 to 20 letters, digits, spaces and - ’ . only.</span>
            </label>
          ) : (
            <p className="beta-name">
              <strong>{suggested}</strong>
            </p>
          )}
          <div className="beta-name-actions">
            {typing ? (
              <button type="button" className="text-button" onClick={() => setTyping(false)}>
                Use a made-up name
              </button>
            ) : (
              <>
                <button type="button" className="text-button" onClick={() => setSuggested(madeUpName())}>
                  Pick another
                </button>
                <button type="button" className="text-button" onClick={() => setTyping(true)}>
                  Use my own name
                </button>
              </>
            )}
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row">
            <button type="submit" className="button primary" disabled={busy} data-autofocus={typing ? undefined : true}>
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

/**
 * The Boards, in their own section at the top of Achievements (WM, 9 Dec 2026: moved out of the beta test's
 * section); leagues only while the public ones are hidden. For a joined tester only; anyone else sees nothing.
 */
export const BoardsSection = ({ scope, onNavigate }: Props) => {
  const status = betaStatus(useBeta());
  if (status !== 'joined') return null;
  const words = boardWords();
  return (
    <section className="results-card boards-card" aria-labelledby="results-boards">
      <h2 id="results-boards">{words.title}</h2>
      <p>{words.about}</p>
      <div className="actions-row">
        <button type="button" className="button primary" onClick={() => onNavigate({ name: 'boards', scope })}>
          {words.open}
        </button>
      </div>
      <LeagueHelp />
    </section>
  );
};

export const BetaSection = ({ onNavigate }: Pick<Props, 'onNavigate'>) => {
  const beta = useBeta();
  const status = betaStatus(beta);
  if (status === 'unasked') return null; // can't happen: the welcome stands over everything
  const detail = (
    <a
      href="#/beta"
      onClick={(event) => {
        event.preventDefault();
        policyLink('awards');
        onNavigate({ name: 'beta' });
      }}
    >
      Data policy
    </a>
  );
  return (
    <section className="results-card beta-card" aria-labelledby="results-beta">
      <h2 id="results-beta" tabIndex={-1}>
        This beta test
      </h2>
      {status === 'joined' ? (
        <>
          <NameGate />
          <p className="beta-you">
            You’re in the beta test as <strong>{beta?.name}</strong>. <ChangeName name={beta?.name ?? ''} />
          </p>
          <p className="meta results-note">
            You can <LeaveBeta variant="link" /> at any time: leaving deletes everything at once, on the server and on this device. {detail}
          </p>
        </>
      ) : (
        <>
          <p>What the beta test records has changed. Nothing is sent until you’ve read it.</p>
          <div className="actions-row">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                try {
                  sessionStorage.removeItem(LATER_KEY);
                } catch {
                  // shown on the next launch instead
                }
                window.location.reload();
              }}
            >
              Read what’s changed
            </button>
          </div>
          <p className="meta results-note">
            Or <LeaveBeta variant="link" />: leaving deletes everything at once, on the server and on this device.
          </p>
        </>
      )}
    </section>
  );
};
