// Post my score, on the Daily's summary (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester
// sees"). Beta testers only, never automatic: the first post asks which name to show; afterwards the
// result ("You beat 64% of players today") and today's top 10 with the player's own row.
import { FormEvent, useState } from 'react';
import type { Board, DailyPostResponse } from '../api/contract';
import { api, errorMessage } from '../api/client';
import { canPost, postDaily } from '../beta/daily';
import { activeBeta, useBeta } from '../beta/state';
import { boardScopeName, postSummary } from '../beta/text';
import { formatNumber } from '../lib/strings';
import { DailyRecord, hasPostedDaily, loadDaily } from '../store/progress';
import { chooseName } from '../beta/membership';
import { NameFields, useNamePick } from '../ui/NameChoice';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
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
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState('');
  // The first post's name choice (and the name step for a tester who joined from a link).
  const pick = useNamePick(beta?.name, beta?.nameKind);

  if (!activeBeta(beta)) return null;
  if (!result && !canPost(record)) return null;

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
    if (hasPostedDaily() && !beta?.nameUnchosen) void post();
    else {
      pick.reset(beta?.name, beta?.nameKind);
      setError('');
      setNameSheet(true);
    }
  };

  const scopeName = boardScopeName(record.scope);
  // No start id on this device: the Daily began offline, so an untimed post says so (not "took a while").
  const noStart = !(loadDaily(record.scope, record.day)?.startId ?? record.startId);
  return (
    <div className="post-score">
      {result ? (
        <p className="post-result" role="status">
          {postSummary(result, record.scope, noStart)}{' '}
          <button type="button" className="text-button" onClick={openBoard}>
            Today’s board
          </button>
        </p>
      ) : (
        <>
          <button type="button" className="button primary post-button" onClick={start} disabled={busy}>
            {busy ? 'Posting…' : 'Post your score to the Leaderboard'}
          </button>
          {error && !nameSheet ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}

      <BetaSheet open={nameSheet} title="Post your score to the Leaderboard" onClose={() => setNameSheet(false)}>
        <form className="beta-form" onSubmit={(event) => void postWithName(event)}>
          <p>Your score goes on today’s {scopeName} board under this name:</p>
          <NameFields pick={pick} />
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row">
            <button type="submit" className="button primary" disabled={busy} data-autofocus={pick.typing ? undefined : true}>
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
            <button type="button" className="text-button" onClick={loadBoard}>
              Try again
            </button>
          </p>
        ) : (
          <p className="meta" aria-live="polite">
            Loading the board…
          </p>
        )}
        <p>
          <a
            href={`#/boards/${record.scope}`}
            onClick={(event) => {
              event.preventDefault();
              setBoardOpen(false);
              onNavigate({ name: 'boards', scope: record.scope });
            }}
          >
            See all the boards
          </a>
        </p>
      </BetaSheet>
    </div>
  );
};
