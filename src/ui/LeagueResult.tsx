// Just posted a Daily to a league (WM, 11 Dec 2026): the league's table straight away, with the player's place in
// it. In several leagues, the one with the most players first, and a button for each of the others.
import { useState } from 'react';
import type { DailyPostResponse, League, LeagueSummary } from '../api/contract';
import { api } from '../api/client';
import type { Route } from '../app/router';
import { leagueTable, placeText, rowsAround } from '../beta/league';
import { activeBeta, useBeta } from '../beta/state';
import { leaguePostSummary, todayHeading } from '../beta/text';
import { utcDay } from '../engine/daily';
import type { DailyRecord } from '../store/progress';
import { BetaSheet } from './BetaSheet';
import { LeagueCard } from './LeagueCard';
import { useLoad } from './useLoad';
import './beta.css';

type Props = {
  open: boolean;
  leagues: LeagueSummary[];
  result: DailyPostResponse;
  record: DailyRecord;
  /** This device never got a start id (offline at question 1): why an untimed score is untimed. */
  noStart: boolean;
  onClose: () => void;
  onNavigate: (route: Route) => void;
};

export const LeagueResult = ({ open, leagues, result, record, noStart, onClose, onNavigate }: Props) => {
  const active = activeBeta(useBeta());
  const [chosen, setChosen] = useState('');
  const bySize = [...leagues].sort((a, b) => b.members - a.members);
  const league = bySize.find((l) => l.code === chosen) ?? bySize[0];
  const [load, retry] = useLoad<League>(open && active ? `result:${league.code}` : null, () => api.league(active!.key, league.code));
  // Not the last league's table, for the moment before the next one starts to load.
  const shown = load.state === 'ok' && load.data.code === league.code ? load.data : null;

  if (!active) return null;
  // Yesterday's Daily, finished after midnight UTC: "today" is the new day already, so the week's places.
  const by = record.day === utcDay() ? 'today' : 'week';
  const rows = shown ? leagueTable(shown, record.scope, by) : [];
  const place = placeText(rows, active.playerId, by === 'today' ? 'today' : 'this week');

  return (
    <BetaSheet open={open} title="Score posted" onClose={onClose}>
      <div className="league-result">
        {bySize.length > 1 ? (
          <div className="region-chips" role="group" aria-label="Your leagues">
            {bySize.map((l) => (
              <button key={l.code} type="button" className="region-chip" aria-pressed={l.code === league.code} onClick={() => setChosen(l.code)}>
                <span className="region-chip-face">{l.name}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="league-place" role="status">
          {shown ? <p className="league-place-text">{place ?? 'Your score is in'}</p> : null}
        </div>
        {result.untimed ? <p className="meta">{leaguePostSummary(result, [league], noStart)}</p> : null}
        {shown ? (
          <LeagueCard name={league.name} today={todayHeading(record.scope)} rows={rowsAround(rows, active.playerId, 5)} me={active.playerId} by={by} heading="h3" />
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
