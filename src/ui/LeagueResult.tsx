// The league's table, opened from a Daily's result (WM, 11 Dec 2026), with the player's place in it. In several leagues,
// the one with the most players first, and a button for each of the others.
import { useState } from 'react';
import type { League, LeagueSummary } from '../api/contract';
import { api } from '../api/client';
import type { Route } from '../app/router';
import { leagueTable, placeLine, rowsAround } from '../beta/league';
import { activeBeta, useBeta } from '../beta/state';
import { SENDING_TEXT, tableNote } from '../beta/text';
import type { DailyRecord } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { LeagueCard } from './LeagueCard';
import { useLoad } from './useLoad';
import './beta.css';

type Props = {
  open: boolean;
  /** At least one, the largest first. */
  leagues: LeagueSummary[];
  record: DailyRecord;
  onClose: () => void;
  onNavigate: (route: Route) => void;
};

export const LeagueResult = ({ open, leagues, record, onClose, onNavigate }: Props) => {
  const active = activeBeta(useBeta());
  const [chosen, setChosen] = useState('');
  const league = leagues.find((l) => l.code === chosen) ?? leagues[0];
  const [load, retry] = useLoad<League>(open && active ? `result:${league.code}` : null, () => api.league(active!.key, league.code));
  // Not the last league's table, for the moment before the next one starts to load.
  const shown = load.state === 'ok' && load.data.code === league.code ? load.data : null;

  if (!active) return null;
  // Yesterday's Daily, finished after midnight UTC: "today" is the new day already, so the week's places.
  const by = shown && shown.day !== record.day ? 'week' : 'today';
  const rows = shown ? leagueTable(shown, record.scope, by) : [];

  return (
    <BetaSheet open={open} title={by === 'today' ? 'Today’s scores' : 'This week’s scores'} onClose={onClose}>
      <div className="league-result">
        {leagues.length > 1 ? (
          <div className="league-chips" role="group" aria-label="Your leagues">
            {leagues.map((l) => (
              <button key={l.code} type="button" className="league-chip" aria-pressed={l.code === league.code} onClick={() => setChosen(l.code)}>
                <span className="league-chip-face">{l.name}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="league-place" role="status">
          {shown ? <p>{placeLine(rows, active.playerId) ?? SENDING_TEXT.sent([league])}</p> : null}
        </div>
        {shown ? (
          <LeagueCard name={league.name} note={tableNote(record.scope, by)} rows={rowsAround(rows, active.playerId, 5)} by={by} me={active.playerId} heading="h3" />
        ) : load.state === 'error' ? (
          <p className="form-error" role="alert">
            {load.message}{' '}
            <button type="button" className="mini-button" onClick={retry}>
              Try again
            </button>
          </p>
        ) : (
          <p className="meta">Loading the scores…</p>
        )}
        <div className="actions-row">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'league', scope: record.scope, code: league.code })}>
            Go to the league
          </button>
        </div>
      </div>
    </BetaSheet>
  );
};
