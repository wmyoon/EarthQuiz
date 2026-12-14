// Achievements (WM, 7 Dec 2026; called Results until 8 Dec, still at #/results): play history and progress. Opened from Home: the level bar opens it at
// Level, the streak chip at Streak. Level and streak are one for the player; skills and the history
// follow the World / China switch. Everything here is read from this device's own store.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ResultsFocus, Route } from '../app/router';
import { boardWords } from '../beta/text';
import { utcDay } from '../engine/daily';
import { levelFromXp } from '../engine/levels';
import { dimensionLabel } from '../engine/questions';
import {
  combinedHistory,
  localDayOf,
  MODE_LABEL,
  nextFreezeIn,
  recentByDay,
  roundsByMode,
  streakCalendar,
  StreakDay,
  streakFacts,
  xpByDay,
} from '../engine/results';
import { ROUND_MAX } from '../engine/scoring';
import { formatNumber } from '../lib/strings';
import { HistoryEntry, loadDayStreak, loadFreezes, loadResultsData } from '../store/progress';
import { GeoScope, QuizDimension } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { BetaSection } from '../ui/BetaSection';
import { LeaguesSection } from './Boards';
import { ProgressFile } from '../ui/ProgressFile';
import { BETA_ON } from '../beta/switch';
import './results.css';

type Props = { scope: GeoScope; focus?: ResultsFocus; onNavigate: (route: Route) => void };

const DIMENSIONS: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const CHART_DAYS = 14;
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_STATE_LABEL: Record<StreakDay, string> = { played: 'played', frozen: 'covered by a freeze', missed: 'not played', future: '' };

const shortDate = (day: string, utc = false): string =>
  new Date(utc ? `${day}T00:00:00Z` : `${day}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(utc ? { timeZone: 'UTC' } : {}),
  });

const dayHeading = (day: string, today: string): string => {
  if (day === today) return 'Today';
  const yesterday = new Date(`${today}T12:00:00`);
  yesterday.setDate(yesterday.getDate() - 1);
  return day === localDayOf(yesterday) ? 'Yesterday' : shortDate(day);
};

const scoreText = (h: HistoryEntry): string => {
  if (h.mode === 'bigger' || h.mode === 'choice') return h.note ?? formatNumber(h.score);
  return h.max ? `${formatNumber(h.score)} / ${formatNumber(h.max)}` : formatNumber(h.score);
};

const XpChart = ({ days }: { days: Array<{ day: string; xp: number }> }) => {
  const top = Math.max(50, ...days.map((d) => d.xp));
  const w = 280;
  const h = 72;
  const gap = 4;
  const bar = (w - gap * (days.length - 1)) / days.length;
  const total = days.reduce((sum, d) => sum + d.xp, 0);
  return (
    <figure className="xp-chart">
      <svg viewBox={`0 0 ${w} ${h + 16}`} aria-hidden="true" focusable="false">
        <line x1="0" x2={w} y1={h + 0.5} y2={h + 0.5} className="xp-chart-axis" />
        {days.map((d, i) => {
          const height = d.xp ? Math.max(3, (d.xp / top) * (h - 4)) : 0;
          const x = i * (bar + gap);
          return (
            <g key={d.day}>
              {height ? <rect x={x} y={h - height} width={bar} height={height} rx="2" className={i === days.length - 1 ? 'xp-chart-today' : 'xp-chart-bar'} /> : null}
              {i === 0 || i === days.length - 1 ? (
                <text x={i === 0 ? x : x + bar} y={h + 13} textAnchor={i === 0 ? 'start' : 'end'} className="xp-chart-label">
                  {i === days.length - 1 ? 'Today' : shortDate(d.day).replace(/^\w+ /, '')}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <figcaption className="meta">
        {formatNumber(total)} XP in the last {CHART_DAYS} days
      </figcaption>
      <table className="sr-only">
        <caption>XP each day, last {CHART_DAYS} days</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{shortDate(d.day)}</th>
              <td>{formatNumber(d.xp)} XP</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};

/** What the player does that means they've taken over the scrolling. */
const LET_GO = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export const Results = ({ scope, focus, onNavigate }: Props) => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    // Another tab may finish a round while this one is open.
    const refresh = (): void => setTick((n) => n + 1);
    window.addEventListener('storage', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const data = useMemo(() => loadResultsData(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = localDayOf(new Date());
  const utcToday = utcDay();
  const streak = useMemo(() => loadDayStreak(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const freezes = useMemo(() => loadFreezes(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => combinedHistory(data.history, data.dailies), [data]);
  const level = levelFromXp(data.xp);
  const week = xpByDay(history, 7, today).reduce((sum, d) => sum + d.xp, 0);
  const month = xpByDay(history, 30, today).reduce((sum, d) => sum + d.xp, 0);
  const facts = useMemo(() => streakFacts(data.streakBase, data.streakDays), [data]);
  const calendar = useMemo(() => streakCalendar(data.streakDays, facts.frozen, utcToday), [data, facts, utcToday]);
  const playedToday = data.streakDays.includes(utcToday);
  const freezeIn = nextFreezeIn(streak, freezes);
  const progress = data.scopes[scope];
  const skills = DIMENSIONS.filter((d) => progress.dimensions[d].attempts > 0);
  const modes = roundsByMode(history, scope);
  const groups = recentByDay(history, scope);
  const scopeName = scope === 'world' ? 'World' : 'China';

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const levelRef = useRef<HTMLHeadingElement | null>(null);
  const streakRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    const beta = focus === 'beta' ? document.getElementById('results-beta') : null;
    const target = focus === 'level' ? levelRef.current : focus === 'streak' ? streakRef.current : (beta ?? headingRef.current);
    target?.focus({ preventScroll: true });
    // Level (from Play's level bar), Streak and the beta test are scrolled to. The leagues' card above them loads
    // after this, so the section is kept in place as the page above it grows, until the player scrolls or taps
    // (WM, 11 Dec 2026: the level bar opened Results at its top, with Level out of sight under the leagues).
    const section = focus === 'level' || focus === 'streak' || beta ? target?.closest('section') : null;
    if (!section) return;
    const place = () => section.scrollIntoView({ block: 'start' });
    place();
    const page = section.closest('main');
    const watch = page ? new ResizeObserver(place) : null;
    if (page) watch?.observe(page);
    const stop = () => {
      watch?.disconnect();
      for (const type of LET_GO) window.removeEventListener(type, stop);
    };
    for (const type of LET_GO) window.addEventListener(type, stop, { passive: true, once: true });
    const timer = window.setTimeout(stop, 3000);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [focus]);

  return (
    <main className="app-shell results">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Results
      </h1>

      {BETA_ON ? <LeaguesSection scope={scope} onNavigate={onNavigate} /> : null}

      <section className="results-card" aria-labelledby="results-level" data-focus={focus === 'level' || undefined}>
        <h2 id="results-level" tabIndex={-1} ref={levelRef}>
          Level
        </h2>
        <LevelProgress info={level} />
        <dl className="results-stats">
          <div>
            <dt>Total XP</dt>
            <dd>{formatNumber(data.xp)}</dd>
          </div>
          <div>
            <dt>Last 7 days</dt>
            <dd>+{formatNumber(week)}</dd>
          </div>
          <div>
            <dt>Last 30 days</dt>
            <dd>+{formatNumber(month)}</dd>
          </div>
        </dl>
        <XpChart days={xpByDay(history, CHART_DAYS, today)} />
      </section>

      <section className="results-card" aria-labelledby="results-streak" data-focus={focus === 'streak' || undefined}>
        <h2 id="results-streak" tabIndex={-1} ref={streakRef}>
          Streak
        </h2>
        <p className="streak-now">
          <span aria-hidden="true">🔥</span> <strong>{streak}</strong> {streak === 1 ? 'day' : 'days'}
        </p>
        <p className={playedToday ? 'meta streak-today done' : 'meta streak-today'}>
          {playedToday ? 'Today counts: done.' : streak > 0 ? 'Play today’s Daily or a Review to keep it going.' : 'Play today’s Daily to start a streak.'}
        </p>
        <dl className="results-stats">
          <div>
            <dt>Longest</dt>
            <dd>
              {Math.max(facts.longest, streak)} {Math.max(facts.longest, streak) === 1 ? 'day' : 'days'}
            </dd>
          </div>
          <div>
            <dt>Freezes</dt>
            <dd>
              <span aria-hidden="true">❄</span> {freezes} of 2
            </dd>
          </div>
          <div>
            <dt>Next freeze</dt>
            <dd>{freezeIn === null ? (freezes >= 2 ? 'Full' : '—') : `In ${freezeIn} ${freezeIn === 1 ? 'day' : 'days'}`}</dd>
          </div>
        </dl>
        <table className="streak-calendar">
          <caption className="sr-only">Last five weeks</caption>
          <thead>
            <tr>
              {WEEKDAYS.map((d, i) => (
                <th key={i} scope="col" aria-hidden="true">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {calendar.map((week) => (
              <tr key={week[0].day}>
                {week.map(({ day, state }) => (
                  <td key={day} className={`cal-${state}${day === utcToday ? ' cal-today' : ''}`}>
                    {state === 'future' ? null : (
                      <>
                        <span aria-hidden="true">{state === 'frozen' ? '❄' : Number(day.slice(8))}</span>
                        <span className="sr-only">
                          {shortDate(day, true)}: {DAY_STATE_LABEL[state]}
                          {day === utcToday ? ' (today)' : ''}
                        </span>
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="legend meta" aria-hidden="true">
          <span className="cal-key cal-played" /> played <span className="cal-key cal-frozen">❄</span> freeze <span className="cal-key cal-missed" /> missed
        </p>
        <p className="meta results-note">
          A 7-day streak earns a Freeze that covers a missing day (excludes {boardWords().freeze})
        </p>
      </section>

      <section className="results-card" aria-labelledby="results-skills">
        <h2 id="results-skills">{scopeName} · skills</h2>
        {skills.length ? (
          <ul className="skill-list">
            {skills.map((d) => {
              const s = progress.dimensions[d];
              const average = s.totalScore / s.attempts / ROUND_MAX;
              return (
                <li key={d}>
                  <span className="skill-name">{dimensionLabel(d)}</span>
                  <span className="skill-bar" aria-hidden="true">
                    <span style={{ width: `${Math.round(average * 100)}%` }} />
                  </span>
                  <span className="skill-figure">
                    {Math.round(average * 100)}%<span className="meta"> · {formatNumber(s.attempts)}</span>
                    <span className="sr-only"> average over {s.attempts} questions</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="meta">Play a Classic round or the Daily to see how you do in each kind of question.</p>
        )}
        {skills.length ? <p className="meta results-note">Average score per question.</p> : null}
        {modes.length ? (
          <ul className="mode-counts" aria-label="Rounds per game">
            {modes.map((m) => (
              <li key={m.mode}>
                {MODE_LABEL[m.mode]} <strong>{m.rounds}</strong>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="results-card" aria-labelledby="results-history">
        <h2 id="results-history">{scopeName} · recent rounds</h2>
        {groups.length ? (
          groups.map((group) => (
            <div key={group.day} className="history-day">
              <h3>{dayHeading(group.day, today)}</h3>
              <ul className="history-list">
                {group.rounds.map((h) => (
                  <li key={h.at + h.mode}>
                    <span className="history-mode">
                      {MODE_LABEL[h.mode]}
                      {h.note && h.mode !== 'bigger' && h.mode !== 'choice' ? <span className="meta"> · {h.note}</span> : null}
                    </span>
                    <span className="history-score">{scoreText(h)}</span>
                    <span className="history-xp meta">+{formatNumber(h.xp)} XP</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className="meta">No rounds yet. Rounds you finish from now on show here.</p>
        )}
      </section>

      {BETA_ON ? <BetaSection onNavigate={onNavigate} /> : null}

      <ProgressFile onImported={() => setTick((n) => n + 1)} reset={progress.roundsPlayed > 0 ? scope : undefined} />
    </main>
  );
};
