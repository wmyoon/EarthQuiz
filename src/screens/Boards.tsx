// Boards (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester sees"): today's Daily (World and
// 中国, by the top bar's switch), this week's Daily points and streak, and friend leagues; leagues only
// while the public boards are hidden (WM, 11 Dec 2026: PUBLIC_BOARDS_FROM, api/contract.ts). Beta testers
// only: anyone else sees a line about joining, and nothing is fetched.
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import type { Board, League, LeagueInvitation, LeagueSummary, WeekBoardKind } from '../api/contract';
import { api, errorMessage, isApiError } from '../api/client';
import { Route, routeHash } from '../app/router';
import { utcDay } from '../engine/daily';
import { activeBeta, useBeta } from '../beta/state';
import { canPost } from '../beta/daily';
import { boardScopeName, boardsOpen, boardWords, LEAGUE_HELP, leagueInvite, normaliseCode, weekStart } from '../beta/text';
import { loadDaily } from '../store/progress';
import { GeoScope } from '../types';
import { NameGate } from '../ui/NameGate';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
import { LeagueHelp, LeagueRules } from '../ui/LeagueHelp';
import { Load, useLoad } from '../ui/useLoad';
import './results.css'; // the cards are Awards' own (WM, 11 Dec 2026: one look for leagues everywhere)
import '../ui/beta.css';

const Loaded = <T,>({ load, retry, children }: { load: Load<T>; retry: () => void; children: (data: T) => ReactNode }) =>
  load.state === 'loading' ? (
    <p className="meta" aria-live="polite">
      Loading…
    </p>
  ) : load.state === 'error' ? (
    <p className="form-error" role="alert">
      {load.message}{' '}
      <button type="button" className="text-button" onClick={retry}>
        Try again
      </button>
    </p>
  ) : (
    <>{children(load.data)}</>
  );

/** A row of buttons, one pressed: the site's own switch (shell.css), as wide as its card. */
const Segmented = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) => (
  <div className="seg board-seg" role="group" aria-label={label}>
    {options.map(([id, text]) => (
      <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
        {text}
      </button>
    ))}
  </div>
);

const players = (n: number): string => `${n} ${n === 1 ? 'player' : 'players'}`;

const NotJoined = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => (
  <section className="results-card">
    <p>
      {boardWords().title} are for beta testers.{' '}
      <a
        href={`#/results/${scope}`}
        onClick={(event) => {
          event.preventDefault();
          onNavigate({ name: 'results', scope });
        }}
      >
        Join the beta in Awards
      </a>
      .
    </p>
  </section>
);

const WEEK_LABEL: Record<WeekBoardKind, string> = { points: 'Points', streak: 'Streak' };
const WEEK_HELP: Record<WeekBoardKind, string> = {
  points: 'Scores from both Dailies added up, Monday to Sunday (UTC).',
  streak: 'Days in a row with a posted Daily.',
};

/** This week's scores: the same card on the public boards and in a league. */
const WeekCard = ({ kind, onKind, children }: { kind: WeekBoardKind; onKind: (kind: WeekBoardKind) => void; children: ReactNode }) => (
  <section className="results-card" aria-labelledby="board-week">
    <h2 id="board-week">This week</h2>
    <Segmented label="Which weekly scores" value={kind} options={[['points', WEEK_LABEL.points], ['streak', WEEK_LABEL.streak]]} onChange={onKind} />
    <p className="meta">{WEEK_HELP[kind]}</p>
    {children}
  </section>
);

const DailyBoard = ({ scope, keyValue }: { scope: GeoScope; keyValue: string }) => {
  const day = utcDay();
  const [load, retry] = useLoad<Board>(`daily:${scope}:${day}`, () => api.dailyBoard(scope, day, keyValue));
  return (
    <section className="results-card" aria-labelledby="board-today">
      <h2 id="board-today">Today’s Daily · {boardScopeName(scope)}</h2>
      <Loaded load={load} retry={retry}>
        {(board) => <BoardList board={board} label={`Today’s Daily, ${boardScopeName(scope)}`} empty="No scores yet today. Post yours from the Daily." />}
      </Loaded>
    </section>
  );
};

const WeekBoard = ({ keyValue }: { keyValue: string }) => {
  const [kind, setKind] = useState<WeekBoardKind>('points');
  const week = weekStart(utcDay());
  const [load, retry] = useLoad<Board>(`week:${kind}:${week}`, () => api.weekBoard(kind, week, keyValue));
  return (
    <WeekCard kind={kind} onKind={setKind}>
      <Loaded load={load} retry={retry}>
        {(board) => <BoardList board={board} unit={kind === 'streak' ? 'days' : 'points'} label={`This week, ${WEEK_LABEL[kind]}`} empty="Nothing posted this week yet." />}
      </Loaded>
    </WeekCard>
  );
};

/** A league's code, with Copy and (where the browser can) Share, which also says where to enter it. */
const Invite = ({ league }: { league: LeagueSummary }) => {
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const url = `${window.location.origin}${window.location.pathname}${routeHash({ name: 'join', scope: 'world', code: league.code })}`;
  const message = leagueInvite(league, url);
  const copy = (text: string, done: string, failed: string): void => {
    navigator.clipboard
      .writeText(text)
      .then(() => setStatus(done))
      .catch(() => setStatus(failed));
  };
  // The device's own share panel, with the message filled in; where there isn't one (Firefox on a computer,
  // some apps' browsers), a sheet with the message to copy or email (WM, 11 Dec 2026: always a Share button).
  const share = async (): Promise<void> => {
    setStatus('');
    if (!('share' in navigator)) {
      setOpen(true);
      return;
    }
    try {
      await navigator.share({ text: message });
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) setOpen(true); // AbortError: closed without sending
    }
  };
  const said = (
    <p className="meta league-status" role="status">
      {status}
    </p>
  );
  return (
    <section className="results-card" aria-labelledby="league-invite">
      <h2 id="league-invite">Invite friends</h2>
      <p>{league.members === 1 ? 'Just you so far. Send friends a link, or give them this code:' : 'Send them a link, or give them this code:'}</p>
      <div className="league-code">
        <strong className="code">{league.code}</strong>
        <button type="button" className="button secondary" onClick={() => copy(league.code, 'Code copied.', 'Couldn’t copy: select the code and copy it.')}>
          Copy code
        </button>
      </div>
      <div className="actions-row">
        <button type="button" className="button primary" onClick={() => void share()}>
          Share…
        </button>
        <button type="button" className="button secondary" onClick={() => copy(url, 'Link copied.', `Couldn’t copy. The link is ${url}`)}>
          Copy link
        </button>
      </div>
      {open ? null : said}
      <BetaSheet
        open={open}
        title="Invite friends"
        onClose={() => {
          setOpen(false);
          setStatus('');
        }}
      >
        <p>Send this message to your friends:</p>
        <p className="league-message">{message}</p>
        <div className="actions-row">
          <button type="button" className="button primary" onClick={() => copy(message, 'Message copied.', 'Couldn’t copy: select the message and copy it.')}>
            Copy message
          </button>
          <a className="button secondary" href={`mailto:?subject=${encodeURIComponent('Join my EarthQuiz league')}&body=${encodeURIComponent(message)}`}>
            Email…
          </a>
        </div>
        {said}
      </BetaSheet>
    </section>
  );
};

/** Start or Join: a button that opens a sheet with one box to fill in. */
const LeagueForm = ({
  title,
  help,
  button,
  primary,
  submit,
  children,
}: {
  title: string;
  help: string;
  button: string;
  primary?: boolean;
  submit: () => Promise<void>;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await submit();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className={`button ${primary ? 'primary' : 'secondary'}`}
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        {title}
      </button>
      <BetaSheet open={open} title={title} onClose={() => setOpen(false)}>
        <form className="beta-form" onSubmit={(event) => void send(event)}>
          <p>{help}</p>
          {children}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? `${button}ing…` : button}
          </button>
        </form>
      </BetaSheet>
    </>
  );
};

/** Start a league, Join a league. Either one leads to the league's page, where its code and scores are. */
const StartOrJoin = ({ scope, keyValue, onNavigate }: { scope: GeoScope; keyValue: string; onNavigate: (route: Route) => void }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const enter = (league: League): void => onNavigate({ name: 'league', scope, code: league.code });
  return (
    <div className="actions-row league-actions">
      <LeagueForm
        title="Start a league"
        help="Name it, then invite your friends."
        button="Start"
        primary
        submit={async () => enter(await api.createLeague(keyValue, name.trim()))}
      >
        <label className="field">
          <span>League name</span>
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" minLength={2} maxLength={30} data-autofocus required />
        </label>
      </LeagueForm>
      <LeagueForm
        title="Join a league"
        help="Enter the 6-character code a friend sent you."
        button="Join"
        submit={async () => enter(await api.joinLeague(keyValue, normaliseCode(code)))}
      >
        <label className="field">
          <span>Code</span>
          <input
            type="text"
            className="code"
            value={code}
            onChange={(event) => setCode(normaliseCode(event.target.value))}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            pattern="[A-Z0-9]{6}"
            data-autofocus
            required
          />
        </label>
      </LeagueForm>
    </div>
  );
};

/** The Awards tab's trophy (ui/AppShell), as the leagues' emblem. */
const Trophy = () => (
  <svg className="league-emblem" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M6.5 3h11v6.5a5.5 5.5 0 0 1-11 0ZM6.5 5H3v2a4 4 0 0 0 3.8 4.2M17.5 5H21v2a4 4 0 0 1-3.8 4.2M12 15v3M8 21h8l-1-3H9Z" />
  </svg>
);

const Leagues = ({ scope, keyValue, onNavigate }: { scope: GeoScope; keyValue: string; onNavigate: (route: Route) => void }) => {
  const [load, retry] = useLoad<{ leagues: LeagueSummary[] }>('leagues', () => api.myLeagues(keyValue));
  const startOrJoin = <StartOrJoin scope={scope} keyValue={keyValue} onNavigate={onNavigate} />;
  return (
    <Loaded load={load} retry={retry}>
      {({ leagues }) =>
        leagues.length ? (
          <section className="results-card" aria-labelledby="board-leagues">
            <h2 id="board-leagues">Your leagues</h2>
            <ul className="board-list league-list">
              {leagues.map((league) => (
                <li key={league.code}>
                  <a href={`#/league/${scope}/${league.code}`}>
                    <span className="board-name">{league.name}</span>
                    <span className="meta">
                      {players(league.members)} <span aria-hidden="true">›</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            {startOrJoin}
            <LeagueHelp />
          </section>
        ) : (
          <>
            <section className="results-card league-welcome" aria-labelledby="league-welcome">
              <Trophy />
              <h2 id="league-welcome" className="league-name">
                Leagues
              </h2>
              <p className="league-line">{LEAGUE_HELP.about}</p>
              {startOrJoin}
            </section>
            <section className="results-card" aria-labelledby="league-how">
              <h2 id="league-how">{LEAGUE_HELP.title}</h2>
              <LeagueRules />
            </section>
          </>
        )
      }
    </Loaded>
  );
};

type View = 'today' | 'week' | 'leagues';

export const Boards = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => {
  const beta = useBeta();
  const active = activeBeta(beta);
  const open = boardsOpen();
  const [view, setView] = useState<View>(open ? 'today' : 'leagues');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="app-shell boards">
      <NameGate />
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        {boardWords().title}
      </h1>
      {active ? (
        <>
          {open ? (
            <Segmented
              label="Which boards"
              value={view}
              options={[
                ['today', 'Today'],
                ['week', 'This week'],
                ['leagues', 'Leagues'],
              ]}
              onChange={setView}
            />
          ) : null}
          {view === 'today' ? <DailyBoard scope={scope} keyValue={active.key} /> : null}
          {view === 'week' ? <WeekBoard keyValue={active.key} /> : null}
          {view === 'leagues' ? <Leagues scope={scope} keyValue={active.key} onNavigate={onNavigate} /> : null}
        </>
      ) : (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      )}
    </main>
  );
};

/** Nothing posted today: the way to play today's Daily, or to its result to post it. */
const YourTurn = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => {
  const day = utcDay();
  const record = loadDaily(scope, day);
  if (record && !canPost(record)) return null; // played where its answers weren't kept: nothing to post
  return (
    <div className="actions-row">
      <button type="button" className="button primary" onClick={() => onNavigate({ name: 'daily', scope, day })}>
        {record ? 'Post your score' : 'Play today’s Daily'}
      </button>
    </div>
  );
};

/** What an invitation link opens: the league's name, and Join (WM, 11 Dec 2026). Already in it: straight to its page. */
export const LeagueInvite = ({ scope, code, onNavigate }: { scope: GeoScope; code: string; onNavigate: (route: Route) => void }) => {
  const active = activeBeta(useBeta());
  // null: no league has that code (any more).
  const [load, retry] = useLoad<LeagueInvitation | null>(active ? `invite:${code}` : null, () =>
    api.leagueInvitation(active!.key, code).catch((e: unknown) => {
      if (isApiError(e) && e.code === 'not_found') return null;
      throw e;
    }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  // In place of the invitation, so Back doesn't return to it.
  const joinedCode = load.state === 'ok' && load.data?.joined ? load.data.code : null;
  useEffect(() => {
    if (joinedCode) window.location.replace(routeHash({ name: 'league', scope, code: joinedCode }));
  }, [joinedCode, scope]);

  const join = async (): Promise<void> => {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      const league = await api.joinLeague(active.key, code);
      window.location.replace(routeHash({ name: 'league', scope, code: league.code }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <main className="app-shell boards">
      <NameGate />
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Invitation
      </h1>
      {!active ? (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      ) : (
        <Loaded load={load} retry={retry}>
          {(invitation) =>
            !invitation ? (
              <section className="results-card">
                <p>This invitation doesn’t work any more. Ask your friend for a new one.</p>
                <div className="actions-row">
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'boards', scope })}>
                    {boardWords().back}
                  </button>
                </div>
              </section>
            ) : invitation.joined ? null : (
              <section className="results-card league-welcome" aria-labelledby="league-invited">
                <Trophy />
                <p>You’re invited to a league</p>
                <h2 id="league-invited" className="league-name">
                  {invitation.name} <span className="meta">· {players(invitation.members)}</span>
                </h2>
                <p className="league-line">{LEAGUE_HELP.about}</p>
                <p>{LEAGUE_HELP.seen}</p>
                {error ? (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="actions-row league-actions">
                  <button type="button" className="button primary" disabled={busy} onClick={() => void join()}>
                    {busy ? 'Joining…' : 'Join this league'}
                  </button>
                  <button type="button" className="button secondary" disabled={busy} onClick={() => onNavigate({ name: 'boards', scope })}>
                    Not now
                  </button>
                </div>
                <LeagueHelp />
              </section>
            )
          }
        </Loaded>
      )}
    </main>
  );
};

/** One friend league: its Daily board (the top bar's scope) and this week's, and Leave. */
export const LeagueScreen = ({ scope, code, onNavigate }: { scope: GeoScope; code: string; onNavigate: (route: Route) => void }) => {
  const beta = useBeta();
  const active = activeBeta(beta);
  const [load, retry] = useLoad<League>(active ? `league:${code}` : null, () => api.league(active!.key, code));
  const [kind, setKind] = useState<WeekBoardKind>('points');
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const leave = async (): Promise<void> => {
    if (!active) return;
    setLeaving(true);
    setLeaveError('');
    try {
      await api.leaveLeague(active.key, code);
      setConfirm(false);
      onNavigate({ name: 'boards', scope });
    } catch (e) {
      setLeaveError(isApiError(e) && e.code === 'not_found' ? 'You’re no longer in this league.' : errorMessage(e));
      setLeaving(false);
    }
  };

  const title = load.state === 'ok' ? load.data.name : 'League';
  return (
    <main className="app-shell boards league">
      <NameGate />
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        {title}
      </h1>
      <p className="league-back">
        <a
          href={`#/boards/${scope}`}
          onClick={(event) => {
            event.preventDefault();
            onNavigate({ name: 'boards', scope });
          }}
        >
          ← {boardWords().back}
        </a>
      </p>
      {!active ? (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      ) : (
        <Loaded load={load} retry={retry}>
          {(league) => (
            <>
              <header className="league-head">
                <h2 className="league-name">
                  {league.name} <span className="meta">· {players(league.members)}</span>
                </h2>
                <LeagueHelp />
              </header>
              {league.members === 1 ? <Invite league={league} /> : null}
              <section className="results-card" aria-labelledby="league-today">
                <h2 id="league-today">Today’s Daily · {boardScopeName(scope)}</h2>
                {league.daily[scope].rows.length ? (
                  <BoardList board={league.daily[scope]} label={`${league.name}, today’s Daily, ${boardScopeName(scope)}`} />
                ) : (
                  <p>No one has posted a score yet today.</p>
                )}
                {league.daily[scope].rows.some((row) => row.untimed) ? (
                  <p className="meta">A clock marks an untimed score: it doesn’t count towards weekly points.</p>
                ) : null}
                {league.daily[scope].me ? null : <YourTurn scope={scope} onNavigate={onNavigate} />}
              </section>
              <WeekCard kind={kind} onKind={setKind}>
                <BoardList board={league.week[kind]} unit={kind === 'streak' ? 'days' : 'points'} label={`${league.name}, this week, ${WEEK_LABEL[kind]}`} empty="Nothing posted this week yet." />
              </WeekCard>
              {league.members > 1 ? <Invite league={league} /> : null}
              <button type="button" className="text-button league-leave" onClick={() => setConfirm(true)}>
                Leave this league
              </button>
              <BetaSheet open={confirm} title="Leave this league?" onClose={() => !leaving && setConfirm(false)} noClose role="alertdialog">
                <p>You can join again with its code.</p>
                {leaveError ? (
                  <p className="form-error" role="alert">
                    {leaveError}
                  </p>
                ) : null}
                <div className="actions-row">
                  <button type="button" className="button danger" disabled={leaving} onClick={() => void leave()}>
                    {leaving ? 'Leaving…' : 'Leave'}
                  </button>
                  <button type="button" className="button secondary" data-autofocus disabled={leaving} onClick={() => setConfirm(false)}>
                    Stay
                  </button>
                </div>
              </BetaSheet>
            </>
          )}
        </Loaded>
      )}
    </main>
  );
};
