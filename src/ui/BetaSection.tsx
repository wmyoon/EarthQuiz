// The beta test's part of Achievements: the tester's name, the detail page, and buttons to change the name or
// leave (WM, 11 Dec 2026: buttons, as links are for explanations). Nobody gets here without
// joining (Root's welcome stands over everything), so there is no Join here.
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Route } from '../app/router';
import { policyLink } from '../beta/policy';
import { activeBeta, betaStatus, LATER_KEY, useBeta } from '../beta/state';
import { boardWords } from '../beta/text';
import { GeoScope } from '../types';
import { loadBeta, saveBeta } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { LeagueHelp } from './LeagueHelp';
import { LeaveBeta } from './LeaveBeta';
import { NameFields, useNamePick } from './NameChoice';
import { NameGate } from './NameGate';
import './beta.css';

type Props = { scope: GeoScope; onNavigate: (route: Route) => void };

const ChangeName = ({ name }: { name: string }) => {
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
      <button
        type="button"
        className="mini-button"
        onClick={() => {
          pick.reset(name);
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
          <p>Names can change once a day.</p>
          <NameFields pick={pick} />
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row">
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
            You’re in the beta test as <strong>{beta?.name}</strong>.
          </p>
          <p className="meta results-note">Leaving deletes everything at once, on the server and on this device. {detail}</p>
          {/* Buttons, not links (WM, 11 Dec 2026: links are for explanations). */}
          <div className="mini-buttons">
            <ChangeName name={beta?.name ?? ''} />
            <LeaveBeta variant="small" />
          </div>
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
          <p className="meta results-note">Or leave: that deletes everything at once, on the server and on this device.</p>
          <LeaveBeta variant="small" />
        </>
      )}
    </section>
  );
};
