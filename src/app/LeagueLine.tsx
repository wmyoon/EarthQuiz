// The Daily's result, for someone in a league (board S3 of the Daily audit; WM, 23 Dec 2026): that their score has been
// sent, and their place in the league, in one row that opens the league's table. It took the place of a Post button: the
// score goes by itself (beta/send.ts). When it can't, the row says what happened and what will.
// Always as tall, so nothing on the page moves as the answers come in. In no league: nothing.
import { useEffect, useState } from 'react';
import type { League, LeagueSummary } from '../api/contract';
import { api } from '../api/client';
import { biggestFirst, leagueTable, placeLine } from '../beta/league';
import { useOutdated } from '../beta/outdated';
import { loadMyLeagues, sendAgain, useSendStatus } from '../beta/send';
import { activeBeta, useBeta } from '../beta/state';
import { SENDING_TEXT } from '../beta/text';
import type { DailyRecord } from '../store/progress';
import { Icon } from '../ui/Icon';
import { LeagueResult } from '../ui/LeagueResult';
import { useLoad } from '../ui/useLoad';
import type { Route } from './router';
import '../ui/beta.css'; // the Daily page doesn't load it otherwise

type Props = { record: DailyRecord; onNavigate: (route: Route) => void };

export const LeagueLine = ({ record, onNavigate }: Props) => {
  const beta = useBeta();
  const active = activeBeta(beta);
  const status = useSendStatus(record);
  const outdated = useOutdated();
  const [open, setOpen] = useState(false);
  const [load, retry] = useLoad<{ leagues: LeagueSummary[] }>(active ? 'leagues' : null, loadMyLeagues);
  const leagues = load.state === 'ok' ? biggestFirst(load.data.leagues) : [];
  const first = leagues[0];
  // Once the score is in it, and not before: the first league's table, for the player's place.
  const sent = status.state === 'sent';
  const [table] = useLoad<League>(active && sent && first ? `line:${first.code}` : null, () => api.league(active!.key, first.code));

  // Back online: the score has gone, but the leagues were asked for while there was no connection.
  const missing = load.state === 'error';
  useEffect(() => {
    if (sent && missing) retry();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the score goes; after that it takes a press
  }, [sent]);

  if (!active || status.state === 'none') return null;
  if (load.state === 'ok' ? !first : !beta?.inLeague) return null; // in no league, or not known to be in one

  const name = leagues.length === 1 ? first.name : 'Your leagues';
  if (sent && first) {
    // Yesterday's Daily, finished after midnight UTC, isn't in today's table.
    const league = table.state === 'ok' && table.data.code === first.code && table.data.day === record.day ? table.data : null;
    const place = league && placeLine(leagueTable(league, record.scope, 'today'), active.playerId);
    return (
      <div className="post-score">
        <button type="button" className="league-sent" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name="results" />
          <span className="league-sent-text">
            <strong>{place ? first.name : name}</strong>
            <span role="status">{place ?? SENDING_TEXT.sent(leagues)}</span>
          </span>
          <span className="league-sent-more" aria-hidden="true">
            ›
          </span>
        </button>
        <LeagueResult open={open} leagues={leagues} record={record} onClose={() => setOpen(false)} onNavigate={onNavigate} />
      </div>
    );
  }
  const failed = status.state === 'failed' ? { text: status.message, again: () => void sendAgain() } : sent && load.state === 'error' ? { text: load.message, again: retry } : null;
  return (
    <div className="post-score">
      <div className="league-sent">
        <Icon name="results" />
        <span className="league-sent-text">
          <strong>{name}</strong>
          <span role="status">{failed?.text ?? (status.state === 'waiting' ? SENDING_TEXT.waiting : status.state === 'late' ? SENDING_TEXT.late : sent ? 'Loading the scores…' : SENDING_TEXT.sending)}</span>
        </span>
        {/* A copy too old for the server needs updating, not another try (ui/OutdatedNote has the button). */}
        {failed && !outdated ? (
          <button type="button" className="mini-button" onClick={failed.again}>
            Try again
          </button>
        ) : null}
      </div>
    </div>
  );
};
