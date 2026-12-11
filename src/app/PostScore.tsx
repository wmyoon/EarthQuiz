// Post my score, on the Daily's summary (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester
// sees"). Beta testers only, never automatic: the first post asks which name to show; afterwards the
// result ("You beat 64% of players today") and today's top 10 with the player's own row.
// While the public boards are hidden (WM, 11 Dec 2026: PUBLIC_BOARDS_FROM), a score goes to the player's
// leagues only: no button without a league, just a way to start one. Posting opens the league's table with the
// player's place in it (WM, 11 Dec 2026).
import { FormEvent, useRef, useState } from 'react';
import { isPublicDay, type Board, type DailyPostResponse, type LeagueSummary } from '../api/contract';
import { api, errorMessage } from '../api/client';
import { canPost, postDaily } from '../beta/daily';
import { activeBeta, useBeta } from '../beta/state';
import { boardScopeName, leaguePostSummary, leaguesName, postSummary } from '../beta/text';
import { formatNumber } from '../lib/strings';
import { DailyRecord, hasPostedDaily, loadDaily } from '../store/progress';
import { chooseName } from '../beta/membership';
import { NameFields, useNamePick } from '../ui/NameChoice';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
import { LeagueResult } from '../ui/LeagueResult';
import { useLoad } from '../ui/useLoad';
import { Route } from './router';
// Its own styles (the name links' spacing, the result line): the Daily page doesn't load them otherwise.
import '../ui/beta.css';

type Props = { record: DailyRecord; onNavigate: (route: Route) => void };

export const PostScore = ({ record, onNavigate }: Props) => {
  const beta = useBeta();
  const [result, setResult] = useState<DailyPostResponse | null>(record.post ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nameSheet, setNameSheet] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const tableButton = useRef<HTMLButtonElement | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState('');
  // The first post's name choice (and the name step for a tester who joined from a link).
  const pick = useNamePick(beta?.name);

  const publicDay = isPublicDay(record.day);
  const shown = Boolean(activeBeta(beta) && (result || canPost(record)));
  const [leagues, retryLeagues] = useLoad<{ leagues: LeagueSummary[] }>(shown && !publicDay ? 'leagues' : null, () => api.myLeagues(activeBeta()!.key));

  if (!shown) return null;

  const loadBoard = (): void => {
    const key = activeBeta()?.key;
    if (!key) return;
    setBoardError('');
    api
      .dailyBoard(record.scope, record.day, key)
      .then(setBoard)
      .catch((e: unknown) => setBoardError(errorMessage(e)));
  };

  const openBoard = (): void => {
    setBoardOpen(true);
    if (!board) loadBoard();
  };

  const post = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const posted = await postDaily(record);
      setResult(posted);
      setNameSheet(false);
      if (!publicDay) {
        setTableOpen(true);
        return;
      }
      setBoardOpen(true);
      loadBoard();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  /** First post: change the name first if another was chosen (or the name step is due), then post. */
  const postWithName = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    if (!activeBeta()) return;
    setBusy(true);
    setError('');
    try {
      await chooseName(pick.value());
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    await post();
  };

  const start = (): void => {
    // To a league: one tap, as the name was chosen on joining (WM, 11 Dec 2026).
    if ((!publicDay || hasPostedDaily()) && !beta?.nameUnchosen) void post();
    else {
      pick.reset(beta?.name);
      setError('');
      setNameSheet(true);
    }
  };

  const scopeName = boardScopeName(record.scope);
  // No start id on this device: the Daily began offline, so an untimed post says so (not "took a while").
  const noStart = !(loadDaily(record.scope, record.day)?.startId ?? record.startId);
  const mine = leagues.state === 'ok' ? leagues.data.leagues : [];
  const postLabel = publicDay ? 'Post your score to the Leaderboard' : mine.length === 1 ? 'Post to your league' : 'Post to your leagues';

  const postButton = (
    <>
      <button type="button" className={`button ${publicDay ? 'primary' : 'secondary'} post-button`} onClick={start} disabled={busy}>
        {busy ? 'Posting…' : postLabel}
      </button>
      {error && !nameSheet ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  const link = (route: Route, text: string) => (
    <button type="button" className="mini-button" onClick={() => onNavigate(route)}>
      {text}
    </button>
  );

  /** The public boards hidden: what there is to say or do depends on the leagues the player is in. */
  const toLeagues = () => {
    if (leagues.state === 'loading') return <p className="meta post-note">Loading your leagues…</p>;
    if (leagues.state === 'error') {
      return (
        <p className="meta post-note" role="status">
          {result ? 'Score posted.' : 'Couldn’t load your leagues.'}{' '}
          <button type="button" className="mini-button" onClick={retryLeagues}>
            {result ? 'Show your leagues' : 'Try again'}
          </button>
        </p>
      );
    }
    if (!mine.length) {
      // Nothing to see on an old Daily, which can't be posted any more.
      return canPost(record) ? <p className="post-note">{link({ name: 'boards', scope: record.scope }, 'Start a league with friends')}</p> : null;
    }
    if (!result) return postButton;
    return (
      <>
        <p className="post-result" role="status">
          {leaguePostSummary(result, mine, noStart)}{' '}
          <button type="button" className="mini-button" ref={tableButton} onClick={() => setTableOpen(true)}>
            See the scores
          </button>
        </p>
        <LeagueResult
          open={tableOpen}
          leagues={mine}
          result={result}
          record={record}
          noStart={noStart}
          onClose={() => {
            setTableOpen(false);
            tableButton.current?.focus(); // the Post button that opened it has gone
          }}
          onNavigate={onNavigate}
        />
      </>
    );
  };

  return (
    <div className="post-score">
      {!publicDay ? (
        toLeagues()
      ) : result ? (
        <p className="post-result" role="status">
          {postSummary(result, record.scope, noStart)}{' '}
          <button type="button" className="mini-button" onClick={openBoard}>
            Today’s board
          </button>
        </p>
      ) : (
        postButton
      )}

      <BetaSheet open={nameSheet} title={postLabel} onClose={() => setNameSheet(false)}>
        <form className="beta-form" onSubmit={(event) => void postWithName(event)}>
          <p>{publicDay ? `Your score goes on today’s ${scopeName} board under this name:` : `Your score goes to ${leaguesName(mine)} under this name:`}</p>
          <NameFields pick={pick} />
          {publicDay ? null : <p className="meta">Only people in your leagues can see it.</p>}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row">
            <button type="submit" className="button primary" disabled={busy} data-autofocus>
              {busy ? 'Posting…' : 'Post'}
            </button>
            <button type="button" className="button secondary" onClick={() => setNameSheet(false)}>
              Not now
            </button>
          </div>
        </form>
      </BetaSheet>

      <BetaSheet open={boardOpen} title={`Today’s Daily · ${scopeName}`} onClose={() => setBoardOpen(false)}>
        {result ? (
          <p className="post-result-detail">
            {postSummary(result, record.scope, noStart)}
            <span className="meta">
              {' '}
              Your score: {formatNumber(result.score)} / {formatNumber(result.max)}.
            </span>
          </p>
        ) : null}
        {board ? (
          <BoardList board={board} limit={10} label={`Today’s top 10, ${scopeName}`} />
        ) : boardError ? (
          <p className="form-error" role="alert">
            {boardError}{' '}
            <button type="button" className="mini-button" onClick={loadBoard}>
              Try again
            </button>
          </p>
        ) : (
          <p className="meta" aria-live="polite">
            Loading the board…
          </p>
        )}
        <div className="actions-row">
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setBoardOpen(false);
              onNavigate({ name: 'boards', scope: record.scope });
            }}
          >
            See all the boards
          </button>
        </div>
      </BetaSheet>
    </div>
  );
};
