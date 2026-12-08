// Boards (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester sees"): today's Daily (World and
// 中国, by the top bar's switch), this week's Daily points and streak, and friend leagues. Beta testers
// only: anyone else sees a line about joining, and nothing is fetched.
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import type { Board, League, LeagueSummary, WeekBoardKind } from '../api/contract';
import { api, errorMessage, isApiError } from '../api/client';
import { Route } from '../app/router';
import { utcDay } from '../engine/daily';
import { activeBeta, useBeta } from '../beta/state';
import { boardScopeName, normaliseCode, weekStart } from '../beta/text';
import { GeoScope } from '../types';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
import '../ui/beta.css';

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: T };

/** Loads once per `key` (null: nothing to load). Returns the state and a retry. */
const useLoad = <T,>(key: string | null, load: () => Promise<T>): [Load<T>, () => void] => {
  const [result, setResult] = useState<Load<T>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (key === null) return undefined;
    let live = true;
    setResult({ state: 'loading' });
    loadRef
      .current()
      .then((data) => live && setResult({ state: 'ok', data }))
      .catch((error: unknown) => live && setResult({ state: 'error', message: errorMessage(error) }));
    return () => {
      live = false;
    };
  }, [key, attempt]);
  return [result, () => setAttempt((n) => n + 1)];
};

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

/** A row of buttons, one pressed. */
const Segmented = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) => (
  <div className="board-tabs" role="group" aria-label={label}>
    {options.map(([id, text]) => (
      <button key={id} type="button" className={id === value ? 'board-tab active' : 'board-tab'} aria-pressed={id === value} onClick={() => onChange(id)}>
        {text}
      </button>
    ))}
  </div>
);

const NotJoined = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => (
  <p>
    The boards are for beta testers.{' '}
    <a
      href={`#/results/${scope}`}
      onClick={(event) => {
        event.preventDefault();
        onNavigate({ name: 'results', scope });
      }}
    >
      Join the beta in Results
    </a>
    .
  </p>
);

const WEEK_LABEL: Record<WeekBoardKind, string> = { points: 'Daily points', streak: 'Streak' };

const DailyBoard = ({ scope, keyValue }: { scope: GeoScope; keyValue: string }) => {
  const day = utcDay();
  const [load, retry] = useLoad<Board>(`daily:${scope}:${day}`, () => api.dailyBoard(scope, day, keyValue));
  return (
    <section className="board-section" aria-labelledby="board-today">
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
    <section className="board-section" aria-labelledby="board-week">
      <h2 id="board-week">This week · {WEEK_LABEL[kind]}</h2>
      <Segmented label="Which weekly board" value={kind} options={[['points', 'Daily points'], ['streak', 'Streak']]} onChange={setKind} />
      <p className="meta board-help">
        {kind === 'points' ? 'Both Dailies’ posted scores added up, Monday to Sunday (UTC).' : 'Days in a row with a posted Daily.'}
      </p>
      <Loaded load={load} retry={retry}>
        {(board) => <BoardList board={board} unit={kind === 'streak' ? 'days' : 'points'} label={`This week, ${WEEK_LABEL[kind]}`} empty="Nothing posted this week yet." />}
      </Loaded>
    </section>
  );
};

/** Copy and (where the browser can) Share for a league's code. */
const ShareCode = ({ league }: { league: LeagueSummary }) => {
  const [status, setStatus] = useState('');
  const text = `Join my Geofusion league “${league.name}” with the code ${league.code}.`;
  return (
    <div className="league-code">
      <p>
        Code: <strong className="code">{league.code}</strong>
      </p>
      <div className="actions-row">
        <button
          type="button"
          className="button secondary"
          onClick={() =>
            navigator.clipboard
              .writeText(league.code)
              .then(() => setStatus('Code copied.'))
              .catch(() => setStatus('Couldn’t copy: select the code and copy it.'))
          }
        >
          Copy code
        </button>
        {typeof navigator !== 'undefined' && 'share' in navigator ? (
          <button type="button" className="button secondary" onClick={() => void navigator.share({ text }).catch(() => undefined)}>
            Share…
          </button>
        ) : null}
      </div>
      <p className="meta" role="status">
        {status}
      </p>
    </div>
  );
};

const Leagues = ({ scope, keyValue, onNavigate }: { scope: GeoScope; keyValue: string; onNavigate: (route: Route) => void }) => {
  const [version, setVersion] = useState(0);
  const [load, retry] = useLoad<{ leagues: LeagueSummary[] }>(`leagues:${version}`, () => api.myLeagues(keyValue));
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<{ form: 'create' | 'join'; message: string } | null>(null);
  const [created, setCreated] = useState<League | null>(null);

  const create = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy('create');
    setError(null);
    try {
      const league = await api.createLeague(keyValue, name.trim());
      setCreated(league);
      setName('');
      setVersion((n) => n + 1);
    } catch (e) {
      setError({ form: 'create', message: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const join = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy('join');
    setError(null);
    try {
      const league = await api.joinLeague(keyValue, normaliseCode(code));
      onNavigate({ name: 'league', scope, code: league.code });
    } catch (e) {
      setError({ form: 'join', message: errorMessage(e) });
      setBusy(null);
    }
  };

  return (
    <section className="board-section" aria-labelledby="board-leagues">
      <h2 id="board-leagues">Your leagues</h2>
      <Loaded load={load} retry={retry}>
        {({ leagues }) =>
          leagues.length ? (
            <ul className="league-list">
              {leagues.map((league) => (
                <li key={league.code}>
                  <a href={`#/league/${scope}/${league.code}`}>{league.name}</a>
                  <span className="meta">
                    {' '}
                    {league.members} {league.members === 1 ? 'player' : 'players'} · {league.code}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">No leagues yet. Start one and share its code, or join a friend’s.</p>
          )
        }
      </Loaded>

      <form className="beta-form league-form" onSubmit={(event) => void create(event)}>
        <label className="field">
          <span>Start a league</span>
          <span className="field-row">
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="League name" minLength={2} maxLength={30} required />
            <button type="submit" className="button primary" disabled={busy !== null}>
              {busy === 'create' ? 'Creating…' : 'Create'}
            </button>
          </span>
        </label>
        {error?.form === 'create' ? (
          <p className="form-error" role="alert">
            {error.message}
          </p>
        ) : null}
      </form>
      {created ? (
        <div className="notice league-created" role="status">
          <p>
            <strong>{created.name}</strong> is ready. Share its code so friends can join.
          </p>
          <ShareCode league={created} />
        </div>
      ) : null}

      <form className="beta-form league-form" onSubmit={(event) => void join(event)}>
        <label className="field">
          <span>Join a league</span>
          <span className="field-row">
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(normaliseCode(event.target.value))}
              placeholder="6-letter code"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              pattern="[A-Z0-9]{6}"
              required
            />
            <button type="submit" className="button secondary" disabled={busy !== null}>
              {busy === 'join' ? 'Joining…' : 'Join'}
            </button>
          </span>
        </label>
        {error?.form === 'join' ? (
          <p className="form-error" role="alert">
            {error.message}
          </p>
        ) : null}
      </form>
    </section>
  );
};

type View = 'today' | 'week' | 'leagues';

export const Boards = ({ scope, onNavigate }: { scope: GeoScope; onNavigate: (route: Route) => void }) => {
  const beta = useBeta();
  const active = activeBeta(beta);
  const [view, setView] = useState<View>('today');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="app-shell boards">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Boards
      </h1>
      {active ? (
        <>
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
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        {title}
      </h1>
      <p>
        <a
          href={`#/boards/${scope}`}
          onClick={(event) => {
            event.preventDefault();
            onNavigate({ name: 'boards', scope });
          }}
        >
          ← All boards
        </a>
      </p>
      {!active ? (
        <NotJoined scope={scope} onNavigate={onNavigate} />
      ) : (
        <Loaded load={load} retry={retry}>
          {(league) => (
            <>
              <section className="board-section league-head" aria-label="About this league">
                <p className="league-name">
                  <strong>{league.name}</strong>{' '}
                  <span className="meta">
                    · {league.members} {league.members === 1 ? 'player' : 'players'}
                  </span>
                </p>
                <ShareCode league={league} />
              </section>
              <section className="board-section" aria-labelledby="league-today">
                <h2 id="league-today">Today’s Daily · {boardScopeName(scope)}</h2>
                <BoardList board={league.daily[scope]} label={`${league.name}, today’s Daily, ${boardScopeName(scope)}`} empty="No one in this league has posted today." />
                <p className="meta board-help">A clock marks an untimed score: it counts here, not on the public board.</p>
              </section>
              <section className="board-section" aria-labelledby="league-week">
                <h2 id="league-week">This week · {WEEK_LABEL[kind]}</h2>
                <Segmented label="Which weekly board" value={kind} options={[['points', 'Daily points'], ['streak', 'Streak']]} onChange={setKind} />
                <BoardList board={league.week[kind]} unit={kind === 'streak' ? 'days' : 'points'} label={`${league.name}, this week, ${WEEK_LABEL[kind]}`} empty="Nothing posted this week yet." />
              </section>
              <div className="actions-row">
                <button type="button" className="button secondary" onClick={() => setConfirm(true)}>
                  Leave this league
                </button>
              </div>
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
