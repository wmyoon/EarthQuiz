// The tester's name: Settings' row for it, pressed whole (WM, 26 Dec 2026: no Change button), and the window it opens,
// where the name is changed. The server's rules apply: one change a day, and the first after joining is free (WM,
// 16 Dec 2026: the name they were offered may have been taken by mistake).
//
// The window also lists the player's leagues, each with how many play in it (WM, 26 Dec 2026): a name is only chosen
// for a league, and they are who sees it. Each row opens its league, as on Results (WM, 26 Dec 2026). Asked for as
// Settings opens, so the window doesn't grow once it's open.
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { LeagueSummary } from '../api/contract';
import { routeHash } from '../app/router';
import { loadMyLeagues } from '../beta/send';
import { activeBeta } from '../beta/state';
import { playerCount } from '../beta/text';
import { loadBeta, saveBeta } from '../store/progress';
import type { GeoScope } from '../types';
import { BetaSheet } from './BetaSheet';
import { NameFields, useNamePick } from './NameChoice';
import { GoButton } from './SettingRow';
import { Load, useLoad } from './useLoad';
import './beta.css';

/** The player's leagues, as Results lists them: each row opens its league, on the map Settings was opened from. */
const NameLeagues = ({ scope, load, retry }: { scope: GeoScope; load: Load<{ leagues: LeagueSummary[] }>; retry: () => void }) => (
  <section className="name-leagues" aria-labelledby="name-leagues">
    <h3 id="name-leagues">Your leagues</h3>
    {load.state === 'error' ? (
      <p className="form-error" role="alert">
        {load.message}{' '}
        <button type="button" className="mini-button" onClick={retry}>
          Try again
        </button>
      </p>
    ) : load.state === 'loading' ? (
      <p className="meta">Loading…</p>
    ) : load.data.leagues.length ? (
      <ul className="board-list league-list" aria-labelledby="name-leagues">
        {load.data.leagues.map((league) => (
          <li key={league.code}>
            <a href={routeHash({ name: 'league', scope, code: league.code })}>
              <span className="board-name">{league.name}</span>
              <span className="meta">
                {playerCount(league.members)} <span aria-hidden="true">›</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    ) : (
      <p className="meta">You aren’t in a league.</p>
    )}
  </section>
);

export const ChangeName = ({ name, scope }: { name: string; scope: GeoScope }) => {
  const [open, setOpen] = useState(false);
  const pick = useNamePick(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [leagues, retryLeagues] = useLoad<{ leagues: LeagueSummary[] }>('leagues', loadMyLeagues);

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
    <GoButton
      name="Player name"
      about={name}
      onClick={() => {
        pick.reset(name);
        setError('');
        setDone('');
        setOpen(true);
      }}
    >
      {done ? (
        <span className="sr-only" role="status">
          {done}
        </span>
      ) : null}
      <BetaSheet open={open} title="Change your name" onClose={() => setOpen(false)}>
        {/* Above the name, so that the box and its buttons stay together over the keyboard. */}
        <NameLeagues scope={scope} load={leagues} retry={retryLeagues} />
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
    </GoButton>
  );
};
