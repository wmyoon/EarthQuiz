// Post my score, on the Daily's summary (docs/LEADERBOARD-PLAN.md, "The leaderboard: what the tester
// sees"). Beta testers only, never automatic: the first post asks which name to show; afterwards the
// result ("You beat 64% of players today") and today's top 10 with the player's own row.
import { FormEvent, useState } from 'react';
import type { Board, DailyPostResponse } from '../api/contract';
import { api, errorMessage } from '../api/client';
import { madeUpName } from '../api/names';
import { canPost, postDaily } from '../beta/daily';
import { activeBeta, useBeta } from '../beta/state';
import { boardScopeName, postSummary } from '../beta/text';
import { formatNumber } from '../lib/strings';
import { DailyRecord, hasPostedDaily, loadBeta, saveBeta } from '../store/progress';
import { BetaSheet } from '../ui/BetaSheet';
import { BoardList } from '../ui/BoardList';
import { Route } from './router';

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
  // The first post's name choice.
  const [pending, setPending] = useState<{ name: string; kind: 'madeup' | 'own' }>(() => ({ name: beta?.name ?? '', kind: beta?.nameKind ?? 'madeup' }));
  const [ownName, setOwnName] = useState('');
  const [typing, setTyping] = useState(false);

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

  /** First post: change the name first if another was chosen, then post. */
  const postWithName = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    const current = activeBeta();
    if (!current) return;
    const name = typing ? ownName.trim() : pending.name;
    const kind = typing ? 'own' : pending.kind;
    if (name !== current.name || kind !== current.nameKind) {
      setBusy(true);
      setError('');
      try {
        const me = await api.rename(current.key, name, kind);
        saveBeta({ ...(loadBeta() ?? current), name: me.name, nameKind: me.nameKind });
      } catch (e) {
        setError(errorMessage(e));
        setBusy(false);
        return;
      }
    }
    await post();
  };

  const start = (): void => {
    if (hasPostedDaily()) void post();
    else {
      setPending({ name: beta?.name ?? '', kind: beta?.nameKind ?? 'madeup' });
      setTyping(false);
      setError('');
      setNameSheet(true);
    }
  };

  const scopeName = boardScopeName(record.scope);
  return (
    <div className="post-score">
      {result ? (
        <p className="post-result" role="status">
          {postSummary(result, record.scope)}{' '}
          <button type="button" className="text-button" onClick={openBoard}>
            Today’s board
          </button>
        </p>
      ) : (
        <>
          <button type="button" className="button secondary post-button" onClick={start} disabled={busy}>
            {busy ? 'Posting…' : 'Post my score'}
          </button>
          {error && !nameSheet ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}

      <BetaSheet open={nameSheet} title="Post my score" onClose={() => setNameSheet(false)}>
        <form className="beta-form" onSubmit={(event) => void postWithName(event)}>
          <p>Your score goes on today’s {scopeName} board under this name:</p>
          {typing ? (
            <label className="field">
              <span>Your own name</span>
              <input
                type="text"
                value={ownName}
                onChange={(event) => setOwnName(event.target.value)}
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
              <strong>{pending.name}</strong>
            </p>
          )}
          <div className="beta-name-actions">
            {typing ? (
              <button type="button" className="text-button" onClick={() => setTyping(false)}>
                Use a made-up name
              </button>
            ) : (
              <>
                <button type="button" className="text-button" onClick={() => setPending({ name: madeUpName(), kind: 'madeup' })}>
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
            {postSummary(result, record.scope)}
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
