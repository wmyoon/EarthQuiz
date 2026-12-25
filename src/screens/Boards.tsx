// Boards (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester sees"): today's Daily (World and
// 中国, by the top bar's switch), this week's Daily points, and friend leagues; leagues only
// while the public boards are hidden (WM, 11 Dec 2026: PUBLIC_BOARDS_FROM, api/contract.ts). Beta testers
// only: anyone else sees a line about joining, and nothing is fetched.
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import type { Board, League, LeagueInvitation, LeagueSummary } from '../api/contract';
import { api, errorMessage, isApiError } from '../api/client';
import { Route, routeHash } from '../app/router';
import { dailyNumber, utcDay } from '../engine/daily';
import { activeBeta, useBeta } from '../beta/state';
import { chooseName } from '../beta/membership';
import { boardScopeName, boardsOpen, boardWords, LEAGUE_HELP, LEAGUE_SENDS, leaguesHome, leagueInvite, normaliseCode, playerCount, tableNote, weekLeft, weekStart } from '../beta/text';
import { acceptInvite, inviteAccepted } from '../beta/invite';
import { leagueTable, playedIn, type TableBy } from '../beta/league';
import { recordPress } from '../beta/records';
import { loadMyLeagues, noteInLeague, sendDailies } from '../beta/send';
import { loadDaily, loadDailyProgress } from '../store/progress';
import { GeoScope } from '../types';
import { NameFields, useNamePick, type NamePickState } from '../ui/NameChoice';
import { NAME_STEP_TITLE, NameGate } from '../ui/NameGate';
import { Segmented } from '../ui/Segmented';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
import { useFocused } from '../ui/AppShell';
import { Confetti } from '../ui/Confetti';
import { LeagueHelp, LeagueRules } from '../ui/LeagueHelp';
import { LeagueCard } from '../ui/LeagueCard';
import { LeagueTable } from '../ui/LeagueTable';
import { play } from '../ui/sound';
import { Trophy } from '../ui/Trophy';
import { Load, useLoad } from '../ui/useLoad';
import './results.css'; // the cards are Results' own (WM, 11 Dec 2026: one look for leagues everywhere)
import '../ui/beta.css';

const Loaded = <T,>({ load, retry, children }: { load: Load<T>; retry: () => void; children: (data: T) => ReactNode }) =>
  load.state === 'loading' ? (
    <p className="meta" aria-live="polite">
      Loading…
    </p>
  ) : load.state === 'error' ? (
    <p className="form-error" role="alert">
      {load.message}{' '}
      <button type="button" className="mini-button" onClick={retry}>
        Try again
      </button>
    </p>
  ) : (
    <>{children(load.data)}</>
  );

const NotJoined = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => (
  <section className="results-card">
    <p>{boardWords().title} are for beta testers.</p>
    <div className="actions-row">
      <button type="button" className="button primary" onClick={() => onNavigate({ name: 'settings', scope })}>
        Join the beta in Settings
      </button>
    </div>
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
  const week = weekStart(utcDay());
  const [load, retry] = useLoad<Board>(`week:${week}`, () => api.weekBoard(week, keyValue));
  return (
    <section className="results-card" aria-labelledby="board-week">
      <h2 id="board-week">This week</h2>
      <p className="meta">Scores from both Dailies added up, Monday to Sunday (UTC).</p>
      <Loaded load={load} retry={retry}>
        {(board) => <BoardList board={board} label="This week" empty="Nothing posted this week yet." />}
      </Loaded>
    </section>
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
  const invite: typeof copy = (...what) => {
    recordPress('invite');
    copy(...what);
  };
  // The device's own share panel, with the message filled in; where there isn't one (Firefox on a computer,
  // some apps' browsers), a sheet with the message to copy or email (WM, 11 Dec 2026: always a Share button).
  const share = async (): Promise<void> => {
    recordPress('invite');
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
        <button type="button" className="button secondary" onClick={() => invite(league.code, 'Code copied.', 'Couldn’t copy: select the code and copy it.')}>
          Copy code
        </button>
      </div>
      <div className="actions-row">
        <button type="button" className="button primary" onClick={() => void share()}>
          Share…
        </button>
        <button type="button" className="button secondary" onClick={() => invite(url, 'Link copied.', `Couldn’t copy. The link is ${url}`)}>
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

/**
 * A player name is chosen here, not on joining the beta (WM, 20 Dec 2026): the first time a league is started or joined,
 * its window asks for one as well. `pick` is null for a player who has one.
 */
const useFirstName = (): { pick: NamePickState | null; save: () => Promise<void> } => {
  const unnamed = !useBeta()?.name;
  const pick = useNamePick();
  return { pick: unnamed ? pick : null, save: async () => (unnamed ? chooseName(pick.value()) : undefined) };
};

/** The name's box in a league's window, with what the name is for. */
const FirstName = ({ pick }: { pick: NamePickState | null }) =>
  pick ? (
    <>
      <NameFields pick={pick} />
      <p className="meta">{boardWords().name}</p>
    </>
  ) : null;

/** Start or Join: a button that opens a sheet with one box to fill in (and the player's name, the first time). */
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
  const first = useFirstName();
  const send = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await first.save();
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
          <FirstName pick={first.pick} />
          <p className="meta">{LEAGUE_SENDS}</p>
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
/** `quiet`: side by side and plain, where the player's leagues come first. */
const StartOrJoin = ({ scope, keyValue, quiet, onNavigate }: { scope: GeoScope; keyValue: string; quiet: boolean; onNavigate: (route: Route) => void }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const enter = (league: League): void => {
    noteInLeague();
    onNavigate({ name: 'league', scope, code: league.code, welcome: true });
  };
  return (
    <div className={quiet ? 'actions-row league-actions quiet' : 'actions-row league-actions'}>
      <LeagueForm
        title="Start a league"
        help="Name it, then invite your friends."
        button="Start"
        primary={!quiet}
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

/**
 * The leagues' card: the emblem, a line, Start and Join (WM, 11 Dec 2026: on the Leagues page until there's a
 * league, and at the top of Results). In Results, a ? in its corner for how they work, and the player's leagues
 * themselves, each a way into its page: there's no Leagues page while the public boards are hidden.
 */
const LeaguesBox = ({
  scope,
  keyValue,
  onNavigate,
  help,
  leagues,
  failed,
}: {
  scope: GeoScope;
  keyValue: string;
  onNavigate: (route: Route) => void;
  help?: boolean;
  leagues?: LeagueSummary[];
  /** The player's leagues didn't load (offline): say so, so it doesn't look as if they have none. */
  failed?: { message: string; retry: () => void };
}) => (
  <section className={`results-card league-welcome${help ? ' leagues-box' : ''}`} aria-labelledby="league-welcome">
    {help ? <LeagueHelp /> : null}
    <Trophy />
    <h2 id="league-welcome" className="league-name">
      Leagues
    </h2>
    <p className="league-line">{LEAGUE_HELP.about}</p>
    {failed ? (
      <p className="form-error" role="alert">
        {failed.message}{' '}
        <button type="button" className="mini-button" onClick={failed.retry}>
          Try again
        </button>
      </p>
    ) : null}
    {leagues?.length ? (
      <ul className="board-list league-list" aria-label="Your leagues">
        {leagues.map((league) => (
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
    ) : null}
    <StartOrJoin scope={scope} keyValue={keyValue} quiet={Boolean(leagues?.length)} onNavigate={onNavigate} />
  </section>
);

/** The top of Results, for a joined tester; anyone else sees nothing. */
export const LeaguesSection = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => {
  const active = activeBeta(useBeta());
  const [load, retry] = useLoad<{ leagues: LeagueSummary[] }>(active ? 'leagues' : null, loadMyLeagues);
  if (!active) return null;
  return (
    <LeaguesBox
      scope={scope}
      keyValue={active.key}
      onNavigate={onNavigate}
      help
      leagues={load.state === 'ok' ? load.data.leagues : undefined}
      failed={load.state === 'error' ? { message: load.message, retry } : undefined}
    />
  );
};

const Leagues = ({ scope, keyValue, onNavigate }: { scope: GeoScope; keyValue: string; onNavigate: (route: Route) => void }) => {
  const [load, retry] = useLoad<{ leagues: LeagueSummary[] }>('leagues', loadMyLeagues);
  const startOrJoin = (quiet = false) => <StartOrJoin scope={scope} keyValue={keyValue} quiet={quiet} onNavigate={onNavigate} />;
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
                      {playerCount(league.members)} <span aria-hidden="true">›</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            {startOrJoin(true)}
          </section>
        ) : (
          <>
            <LeaguesBox scope={scope} keyValue={keyValue} onNavigate={onNavigate} />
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
              className="board-seg"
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

/** What a member can do about today: play the Daily (straight into it). Null once it's played: it goes to the league by itself. */
const yourTurn = (scope: GeoScope, league: League, you: string, onNavigate: (route: Route) => void): { label: string; go: () => void } | null => {
  const day = utcDay();
  if (loadDaily(scope, day) || league.today[scope].some((score) => score.playerId === you)) return null;
  const started = Boolean(loadDailyProgress(scope, day));
  return { label: started ? 'Finish today’s Daily' : 'Play today’s Daily', go: () => onNavigate({ name: 'daily', scope, day, start: started ? 'resume' : 'new' }) };
};

/**
 * What an invite link opens: the league's name, and Join (WM, 11 Dec 2026). Already in it: straight to its page.
 * Someone new said yes on the welcome, before choosing a name, so for them this joins without asking again.
 */
export const LeagueInvite = ({ scope, code, onNavigate }: { scope: GeoScope; code: string; onNavigate: (route: Route) => void }) => {
  const active = activeBeta(useBeta());
  const [accepted, setAccepted] = useState(() => inviteAccepted(code));
  // null: no league has that code (any more).
  const [load, retry] = useLoad<LeagueInvitation | null>(active && !accepted ? `invite:${code}` : null, () =>
    api.leagueInvitation(active!.key, code).catch((e: unknown) => {
      if (isApiError(e) && e.code === 'not_found') return null;
      throw e;
    }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useFocused(Boolean(active));
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  // In place of the invitation, so Back doesn't return to it.
  const joinedCode = load.state === 'ok' && load.data?.joined ? load.data.code : null;
  useEffect(() => {
    if (joinedCode) window.location.replace(routeHash({ name: 'league', scope, code: joinedCode }));
  }, [joinedCode, scope]);

  const first = useFirstName();
  const [naming, setNaming] = useState(false);
  const join = async (key: string): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await first.save();
      const league = await api.joinLeague(key, code);
      noteInLeague();
      window.location.replace(routeHash({ name: 'league', scope, code: league.code, welcome: true }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setAccepted(false); // shown the invitation after all, with what went wrong
    }
  };
  const key = active?.key;
  useEffect(() => {
    if (!key || !inviteAccepted(code)) return;
    acceptInvite(null);
    // Said yes on the welcome, then came in with a backup's account that has no name yet: asked for one here.
    if (first.pick) return setAccepted(false);
    void join(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, code]);

  return (
    <main className="app-shell boards">
      <NameGate />
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Invitation
      </h1>
      {!active ? (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      ) : accepted ? (
        <p className="meta" aria-live="polite">
          Joining…
        </p>
      ) : (
        <Loaded load={load} retry={retry}>
          {(invitation) =>
            !invitation ? (
              <section className="results-card">
                <p>This invitation doesn’t work any more. Ask your friend for a new one.</p>
                <div className="actions-row">
                  <button type="button" className="button primary" onClick={() => onNavigate(leaguesHome(scope))}>
                    {boardWords().back}
                  </button>
                </div>
              </section>
            ) : invitation.joined ? null : (
              <section className="results-card league-welcome" aria-labelledby="league-invited">
                <Trophy />
                <p>You’re invited to join</p>
                <h2 id="league-invited" className="league-name">
                  {invitation.name}
                </h2>
                <p>{playerCount(invitation.members)}</p>
                <p className="league-pitch">{LEAGUE_HELP.invited}</p>
                {error && !naming ? (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="actions-row league-actions">
                  {/* With no name yet, it's asked for first, in a window of its own (which stays above the keyboard). */}
                  <button type="button" className="button primary" disabled={busy} onClick={() => (first.pick ? setNaming(true) : void join(active.key))}>
                    {busy && !naming ? 'Joining…' : 'Join the league'}
                  </button>
                  <button type="button" className="button secondary" disabled={busy} onClick={() => onNavigate(leaguesHome(scope))}>
                    Not now
                  </button>
                </div>
                <p className="meta">
                  {LEAGUE_SENDS} {LEAGUE_HELP.seen}
                </p>
                <BetaSheet open={naming} title={NAME_STEP_TITLE} onClose={() => setNaming(false)}>
                  <form
                    className="beta-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void join(active.key);
                    }}
                  >
                    <FirstName pick={first.pick} />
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
            )
          }
        </Loaded>
      )}
    </main>
  );
};

/** Just joined, or just started: congratulations, everyone's scores, and one thing to do next (WM, 11 Dec 2026). */
const LeagueWelcome = ({ league, scope, you, name, onNavigate }: { league: League; scope: GeoScope; you: string; name: string; onNavigate: (route: Route) => void }) => {
  const started = league.members === 1;
  const turn = yourTurn(scope, league, you, onNavigate);
  // Early in the day, before anyone has played: the week, so the first thing they see isn't an empty table.
  const by = league.today[scope].length || !league.week[scope].length ? 'today' : 'week';
  const page = routeHash({ name: 'league', scope, code: league.code });
  useEffect(() => {
    play('round');
  }, []);
  return (
    <>
      <section className="results-card league-welcome league-joined" aria-labelledby="league-joined">
        <Confetti />
        <Trophy />
        <h2 id="league-joined" className="league-name">
          {started ? 'Your league is ready!' : 'You’re in!'}
        </h2>
        <p>
          Congratulations, <strong>{name}</strong>.{' '}
          {started ? (
            <>
              You’ve started <strong>{league.name}</strong>. Now invite your friends.
            </>
          ) : (
            <>
              You’re now a member of <strong>{league.name}</strong>.
            </>
          )}
        </p>
      </section>
      {started ? (
        <Invite league={league} />
      ) : (
        <LeagueCard name={league.name} note={tableNote(scope, by)} rows={leagueTable(league, scope, by)} by={by} me={you} />
      )}
      <div className="league-next">
        <button type="button" className={`button ${turn || started ? 'secondary' : 'primary'}`} onClick={() => window.location.replace(page)}>
          Go to the league
        </button>
        {turn && !started ? (
          <button
            type="button"
            className="button primary"
            onClick={() => {
              window.history.replaceState(null, '', page); // Back comes to the league, not to the welcome again
              turn.go();
            }}
          >
            {turn.label}
          </button>
        ) : null}
      </div>
    </>
  );
};

/** A league's two tables for World or 中国, by the top bar's switch: today's Daily, and the week (board S4 of the Daily audit). */
const LeagueScores = ({ league, scope, me }: { league: League; scope: GeoScope; me?: string }) => {
  const [by, setBy] = useState<TableBy>('today');
  const rows = leagueTable(league, scope, by);
  const played = playedIn(rows);
  return (
    <section className="league-scores" aria-labelledby="league-scores">
      <h2 id="league-scores" className="league-title">
        {league.name}
      </h2>
      <Segmented
        className="board-seg"
        label="Which scores"
        value={by}
        options={[
          ['today', 'Today'],
          ['week', 'This week'],
        ]}
        onChange={setBy}
      />
      <p className="eyebrow">
        {by === 'today'
          ? `Daily #${dailyNumber(league.day)} · ${boardScopeName(scope)} · ${played ? `${played} played` : 'nobody yet'}`
          : `${boardScopeName(scope)} · ${weekLeft(league.day)}`}
      </p>
      <LeagueTable rows={rows} by={by} me={me} label={`${league.name}: ${tableNote(scope, by)}`} />
      <div className="league-rules">
        <p>{LEAGUE_HELP.closer}</p>
        {by === 'today' ? <p>{LEAGUE_HELP.time}</p> : null}
        <p>{LEAGUE_HELP.six}</p>
      </div>
    </section>
  );
};

type LeagueProps = { scope: GeoScope; code: string; welcome?: boolean; onNavigate: (route: Route) => void };

/** One friend league: everyone's scores, what to do about today, an invitation to send, and Leave. */
export const LeagueScreen = ({ scope, code, welcome, onNavigate }: LeagueProps) => {
  const beta = useBeta();
  const active = activeBeta(beta);
  // A Daily still to be sent goes first (one played before joining, say), so the tables have it.
  const [load, retry] = useLoad<League>(active ? `league:${code}` : null, () => sendDailies().then(() => api.league(active!.key, code)));
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useFocused(Boolean(welcome));
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [welcome]);

  const leave = async (): Promise<void> => {
    if (!active) return;
    setLeaving(true);
    setLeaveError('');
    try {
      await api.leaveLeague(active.key, code);
      setConfirm(false);
      onNavigate(leaguesHome(scope));
    } catch (e) {
      setLeaveError(isApiError(e) && e.code === 'not_found' ? 'You’re no longer in this league.' : errorMessage(e));
      setLeaving(false);
    }
  };

  const scores = (league: League) => {
    const turn = active && yourTurn(scope, league, active.playerId, onNavigate);
    return (
      <>
        <LeagueScores league={league} scope={scope} me={active?.playerId} />
        {turn ? (
          // Alone in it, inviting friends comes first.
          <button type="button" className={`button ${league.members > 1 ? 'primary' : 'secondary'}`} onClick={turn.go}>
            {turn.label}
          </button>
        ) : null}
      </>
    );
  };

  return (
    <main className={welcome ? 'app-shell boards league league-new' : 'app-shell boards league'}>
      <NameGate />
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        {load.state === 'ok' ? load.data.name : 'League'}
      </h1>
      {!active ? (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      ) : (
        <Loaded load={load} retry={retry}>
          {(league) =>
            welcome ? (
              <LeagueWelcome league={league} scope={scope} you={active.playerId} name={active.name ?? ''} onNavigate={onNavigate} />
            ) : (
              <>
                {scores(league)}
                <Invite league={league} />
                <button type="button" className="mini-button" onClick={() => setConfirm(true)}>
                  Leave this league
                </button>
                <BetaSheet open={confirm} title="Leave this league?" onClose={() => !leaving && setConfirm(false)} noClose role="alertdialog">
                  <p>You can join again with its link or code.</p>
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
            )
          }
        </Loaded>
      )}
    </main>
  );
};
