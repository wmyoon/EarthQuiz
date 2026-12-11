// Opening a Daily from a link (a shared result, a bookmark, a typed address): Home, with this small dialog
// over it, so a new player sees where they are and can say no (WM, 10 Dec 2026, replacing the full-screen
// intro). Shown each time such a link is opened; Not now just closes it.
import { isPublicDay } from '../api/contract';
import { activeBeta } from '../beta/state';
import { dailyNumber, msUntilNextDaily, utcDay } from '../engine/daily';
import { dailyLabel } from '../engine/share';
import { hoursMinutes } from '../app/roundHelpers';
import type { Route } from '../app/router';
import { loadDailyProgress } from '../store/progress';
import type { GeoScope } from '../types';
import { BetaSheet } from '../ui/BetaSheet';
import '../ui/beta.css';

type Props = { scope: GeoScope; day: string; onClose: () => void; onNavigate: (route: Route) => void };

const shortDate = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export const DailyLinkDialog = ({ scope, day, onClose, onNavigate }: Props) => {
  const today = utcDay();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const saved = loadDailyProgress(scope, day);
  const isToday = day === today;
  // Started before midnight UTC and finished now: it still counts (pendingYesterdayDaily).
  const countsYesterday = Boolean(saved && day === yesterday && saved.startedDay === day);
  const region = scope === 'china' ? ' · China' : '';
  const title = isToday ? `Today’s Daily${region}` : `Daily ${dailyLabel(dailyNumber(day), day)} · ${shortDate(day)}${region}`;
  const play = (): void => onNavigate({ name: 'daily', scope, day, start: saved ? 'resume' : 'new' });
  const where = saved ? `question ${Math.min(saved.index + 1, saved.questions.length)} of ${saved.questions.length}` : '';

  let text: string;
  let note = '';
  let go: string;
  let stay: string;
  if (saved && isToday) {
    text = `You’re partway through today’s Daily: ${where}.`;
    if (activeBeta() && isPublicDay(day)) note = 'Finish within 5 minutes of starting to make the leaderboard.';
    go = 'Resume';
    stay = 'Later';
  } else if (countsYesterday) {
    text = `You started yesterday’s Daily before midnight UTC (${where}). Finish it now and it still counts for your streak.`;
    go = 'Resume';
    stay = 'Later';
  } else if (isToday) {
    text = 'Five questions, the same for everyone today. You get one go.';
    note = `A new Daily in ${hoursMinutes(msUntilNextDaily())}.`;
    go = 'Play now';
    stay = 'Not now';
  } else {
    text = saved
      ? `A past Daily you started (${where}). It doesn’t count for your streak.`
      : 'The five questions everyone had that day. It doesn’t count for your streak.';
    go = saved ? 'Resume' : 'Play this past Daily';
    stay = 'Go to today’s';
  }

  return (
    <BetaSheet open title={title} onClose={onClose} noClose>
      <div className="daily-link">
        <p>{text}</p>
        {note ? <p className="meta">{note}</p> : null}
        <div className="actions-row">
          <button type="button" className="button primary" onClick={play} data-autofocus>
            {go}
          </button>
          <button type="button" className="button secondary" onClick={onClose}>
            {stay}
          </button>
        </div>
      </div>
    </BetaSheet>
  );
};
