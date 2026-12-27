// What a copy of EarthQuiz shows once its account is played in another copy (one copy plays, beta/moved.ts): where to
// play, and nothing else. WM chose this layout on 27 Dec 2026, "the app's own page": the top bar, a card as an
// invitation has, and no tabs, as there is nowhere to go.
//
// - Opened as usual: the card, and the way back in a row ("Play here instead"), for someone whose app has gone.
// - Opened by a league's invitation: the invitation, which can be accepted here. On an iPhone a link always opens
//   Safari, never the app on the Home Screen, so it could otherwise not be accepted at all. The league is then played
//   in the copy that holds the account.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage, isApiError } from '../api/client';
import type { LeagueInvitation, Moved as MovedTo } from '../api/contract';
import { playHere } from '../beta/membership';
import { dayWords, INSTEAD, lastPlayed, movedWords } from '../beta/movedWords';
import { deviceClass } from '../beta/records';
import { boardWords, LEAGUE_HELP, LEAGUE_SENDS, playerCount } from '../beta/text';
import { fromHomeScreen } from '../beta/visitRecord';
import { loadStore } from '../store/progress';
import { Logo } from '../ui/AppShell';
import { BetaSheet } from '../ui/BetaSheet';
import { NameFields, useNamePick } from '../ui/NameChoice';
import { NAME_STEP_TITLE } from '../ui/NameGate';
import { Setting } from '../ui/SettingRow';
import { Trophy } from '../ui/Trophy';
import { useLoad } from '../ui/useLoad';
import '../ui/beta.css';
import './results.css';
import './settings.css';
import './moved.css';

/** The app as it stands on a Home Screen: its picture with its name under it. */
const HomeIcon = () => (
  <span className="moved-icon" aria-hidden="true">
    <img src="/apple-touch-icon.png" alt="" width={60} height={60} />
    <span>EarthQuiz</span>
  </span>
);

/** The app's top bar as Home has it: the logo and the name. Neither leads anywhere. */
const Bar = () => (
  <header className="site-bar">
    <div className="site-bar-row">
      <span className="site-wordmark">
        <Logo />
      </span>
      <p className="site-title site-title-home">
        <span className="site-name">EarthQuiz</span>
      </p>
    </div>
  </header>
);

type Said = ReturnType<typeof movedWords>;

/** The way back, for someone who can no longer play where the account went: this copy takes it, with the progress it has. */
const Instead = ({ said }: { said: Said }) => {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const take = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await playHere(); // Root draws the app again once this copy holds the account
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <div className="results-card settings-card moved-instead">
      <Setting name={INSTEAD.name} about={<p className="meta">{said.insteadAbout}</p>}>
        <button type="button" className="mini-button" aria-haspopup="dialog" onClick={() => setAsking(true)}>
          {INSTEAD.button}
        </button>
      </Setting>
      <BetaSheet open={asking} title={INSTEAD.title} onClose={() => (busy ? undefined : setAsking(false))} noClose role="alertdialog" required={busy}>
        {said.ask.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="actions-row side-by-side">
          <button type="button" className="button primary" disabled={busy} onClick={() => void take()}>
            {INSTEAD.button}
          </button>
          <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setAsking(false)}>
            {INSTEAD.cancel}
          </button>
        </div>
      </BetaSheet>
    </div>
  );
};

/**
 * A league's invitation, in a copy that no longer plays. Joining is the account's, so it works from here; a first name
 * is asked for if the server says the account has none (this copy's own record of the name may be out of date).
 */
const Invitation = ({ keyValue, invitation, said, toHome, onNotNow }: { keyValue: string; invitation: LeagueInvitation; said: Said; toHome: boolean; onNotNow: () => void }) => {
  const [joined, setJoined] = useState(invitation.joined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [naming, setNaming] = useState(false);
  const pick = useNamePick();
  const title = useRef<HTMLHeadingElement | null>(null);
  // Joining takes its button away: the card's heading has the focus next, and what it now says is read out.
  const joinedHere = joined && !invitation.joined;
  useEffect(() => {
    if (joinedHere) title.current?.focus({ preventScroll: true });
  }, [joinedHere]);
  const join = async (withName: boolean): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      if (withName) {
        const { name, kind } = pick.value();
        await api.rename(keyValue, name, kind);
      }
      await api.joinLeague(keyValue, invitation.code);
      setNaming(false);
      setJoined(true);
    } catch (e) {
      if (isApiError(e) && e.code === 'name_needed' && !withName) setNaming(true);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (joined) {
    return (
      <section className="results-card league-welcome" aria-labelledby="moved-title">
        <Trophy />
        <p>You’ve joined</p>
        <h1 id="moved-title" className="league-name" tabIndex={-1} ref={title}>
          {invitation.name}
        </h1>
        <p className="league-pitch">{said.joined}</p>
        {toHome ? <HomeIcon /> : null}
      </section>
    );
  }
  return (
    <section className="results-card league-welcome" aria-labelledby="moved-title">
      <Trophy />
      <p>You’re invited to join</p>
      <h1 id="moved-title" className="league-name" tabIndex={-1} ref={title}>
        {invitation.name}
      </h1>
      <p>{playerCount(invitation.members)}</p>
      <p className="league-pitch">{LEAGUE_HELP.invited}</p>
      {error && !naming ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="actions-row league-actions">
        <button type="button" className="button primary" disabled={busy} onClick={() => void join(false)}>
          {busy && !naming ? 'Joining…' : 'Join the league'}
        </button>
        <button type="button" className="button secondary" disabled={busy} onClick={onNotNow}>
          Not now
        </button>
      </div>
      <p className="meta">{said.whereLeague}</p>
      <p className="meta">
        {LEAGUE_SENDS} {LEAGUE_HELP.seen}
      </p>
      <BetaSheet open={naming} title={NAME_STEP_TITLE} onClose={() => setNaming(false)}>
        <form
          className="beta-form"
          onSubmit={(event) => {
            event.preventDefault();
            void join(true);
          }}
        >
          <NameFields pick={pick} />
          <p className="meta">{boardWords().name}</p>
          <p className="meta">{LEAGUE_SENDS}</p>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Joining…' : 'Join the league'}
          </button>
        </form>
      </BetaSheet>
    </section>
  );
};

/** `keyValue`: this copy's key. `invite`: the code of a league's invitation the page was opened by, if it was. */
export const Moved = ({ keyValue, moved, invite }: { keyValue: string; moved: MovedTo; invite?: string }) => {
  // "Your Home Screen" is this device's only for a browser on a phone or tablet whose account went into an app there.
  const toHome = moved.home && !fromHomeScreen() && deviceClass() !== 'desktop';
  const said = useMemo(() => movedWords(toHome, dayWords(moved.at), dayWords(lastPlayed(loadStore()))), [toHome, moved.at]);
  const [put, setPut] = useState(false); // Not now: the invitation is put away
  // null: no league has that code (any more).
  const [load, retry] = useLoad<LeagueInvitation | null>(invite && !put ? `moved-invite:${invite}` : null, () =>
    api.leagueInvitation(keyValue, invite!).catch((e: unknown) => {
      if (isApiError(e) && e.code === 'not_found') return null;
      throw e;
    }),
  );
  const invited = Boolean(invite) && !put;
  const invitation = invited && load.state === 'ok' ? load.data : undefined;
  const main = useRef<HTMLElement | null>(null);
  // The page replaces whatever was there: its heading is read out, as a screen's is when the app moves to it.
  const shows = invitation ? 'invitation' : invited && load.state === 'loading' ? 'loading' : 'moved';
  useEffect(() => {
    main.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }, [shows]);
  return (
    <>
      <Bar />
      <div className="app-frame">
        <main className="app-shell boards moved-page" ref={main}>
          {invitation ? (
            <Invitation keyValue={keyValue} invitation={invitation} said={said} toHome={toHome} onNotNow={() => setPut(true)} />
          ) : invited && load.state === 'loading' ? (
            <p className="meta" aria-live="polite">
              Loading…
            </p>
          ) : (
            <>
              {invited && load.state === 'error' ? (
                <p className="form-error" role="alert">
                  {load.message}{' '}
                  <button type="button" className="mini-button" onClick={retry}>
                    Try again
                  </button>
                </p>
              ) : null}
              {invited && load.state === 'ok' ? (
                <section className="results-card">
                  <p>This invitation doesn’t work any more. Ask your friend for a new one.</p>
                </section>
              ) : null}
              <section className="results-card league-welcome" aria-labelledby="moved-title">
                {toHome ? <HomeIcon /> : null}
                <h1 id="moved-title" className="league-name" tabIndex={-1}>
                  {said.title}
                </h1>
                <p>{said.line}</p>
              </section>
              <Instead said={said} />
            </>
          )}
        </main>
      </div>
    </>
  );
};

export default Moved;
