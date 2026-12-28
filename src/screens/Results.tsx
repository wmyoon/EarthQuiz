// Results (WM, 7 Dec 2026): leagues, the Daily, play history and progress. Its tab opens it at the top;
// #/results/world/daily, /level and /streak open it at that part (the Games page's level bar and streak chip did,
// until 24 Dec 2026). The Daily's part holds the streak and the calendar of every Daily (WM, 27 Dec 2026: they were a
// part and a page of their own, Daily History). Level and streak are one for the player; the Daily's figures, skills,
// stamps and the history follow the World / China switch. Everything here is read from this device's own store.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayLeft, ResultsFocus, Route } from '../app/router';
import { activeBeta, useBeta } from '../beta/state';
import { utcDay } from '../engine/daily';
import { dailyFacts } from '../engine/dailyHistory';
import { FREEZE_EVERY, levelFromXp, MAX_FREEZES } from '../engine/levels';
import { dimensionLabel } from '../engine/questions';
import {
  combinedHistory,
  coveringNote,
  localDayOf,
  MODE_LABEL,
  nextFreezeIn,
  recentByDay,
  roundsByMode,
  historyNote,
  historyScore,
  streakFacts,
  xpByDay,
} from '../engine/results';
import { HINT_COST, ROUND_MAX } from '../engine/scoring';
import { formatNumber } from '../lib/strings';
import { loadCoveredDays, loadDayStreak, loadFreezes, loadPassport, loadResultsData } from '../store/progress';
import { GeoScope, QuizDimension } from '../types';
import { Icon } from '../ui/Icon';
import { JumpBar, Part, useJumps } from '../ui/JumpBar';
import { LevelProgress } from '../ui/LevelProgress';
import { NameGate } from '../ui/NameGate';
import { SheetButton } from '../ui/Sheet';
import { LeaguesSection } from './Boards';
import { useFresh } from './DailyBanner';
import { DailyCalendar } from './DailyCalendar';
import { DailyPart } from './DailyPart';
import { StampsPart } from './StampsPart';
import { BETA_ON } from '../beta/switch';
import './results.css';

type Props = { scope: GeoScope; focus?: ResultsFocus; onNavigate: (route: Route) => void };

const DIMENSIONS: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const CHART_DAYS = 14;

const shortDate = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

const dayHeading = (day: string, today: string): string => {
  if (day === today) return 'Today';
  const yesterday = new Date(`${today}T12:00:00`);
  yesterday.setDate(yesterday.getDate() - 1);
  return day === localDayOf(yesterday) ? 'Yesterday' : shortDate(day);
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
      {/* Nothing to plot yet: the chart folds to its caption (WM, 21 Dec 2026). */}
      {total === 0 ? null : (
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
      )}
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

/**
 * The page's parts, in order, for the row of buttons at its top. The leagues' card is a joined tester's only. The
 * streak has no button: it is in the Daily's part, over the calendar.
 */
const OWN_PARTS: Part[] = [
  { id: 'results-daily', label: 'Daily' },
  { id: 'results-level', label: 'Level' },
  { id: 'results-skills', label: 'Skills' },
  { id: 'results-stamps', label: 'Stamps' },
  { id: 'results-history', label: 'History' },
];
const LEAGUES_PART: Part = { id: 'league-welcome', label: 'Leagues' };

/**
 * The map and part being read as this page goes. The top bar stays in view (WM, 17 Dec 2026), so World / 中国 can be
 * switched from any part: the other map's page takes this one's place at once, and opens at the same part.
 */
let wasReading: { scope: GeoScope; part: string } | null = null;

export const Results = ({ scope, focus, onNavigate }: Props) => {
  // Read again when another tab plays, this one comes back into view, or the day ends (00:00 UTC): the calendar gains
  // its new day.
  const [tick] = useFresh();

  const data = useMemo(() => loadResultsData(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = localDayOf(new Date());
  const utcToday = utcDay();
  const streak = useMemo(() => loadDayStreak(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const freezes = useMemo(() => loadFreezes(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const covered = useMemo(() => loadCoveredDays(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const passport = useMemo(() => loadPassport(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => combinedHistory(data.history, data.dailies), [data]);
  const level = levelFromXp(data.xp);
  const daily = useMemo(() => dailyFacts(data.dailies, scope), [data, scope]);
  const week = xpByDay(history, 7, today).reduce((sum, d) => sum + d.xp, 0);
  const month = xpByDay(history, 30, today).reduce((sum, d) => sum + d.xp, 0);
  const facts = useMemo(() => streakFacts(data.streakBase, data.streakDays), [data]);
  const longest = Math.max(facts.longest, streak);
  // The calendar's two marks: the days that counted for the streak, and those a freeze covered or is covering.
  const counted = useMemo(() => new Set(data.streakDays), [data]);
  const frozen = useMemo(() => new Set([...facts.frozen, ...covered]), [facts, covered]);
  const playedToday = data.streakDays.includes(utcToday);
  const freezeIn = nextFreezeIn(streak, freezes);
  const progress = data.scopes[scope];
  const skills = DIMENSIONS.filter((d) => progress.dimensions[d].attempts > 0);
  const modes = roundsByMode(history, scope);
  const groups = recentByDay(history, scope);
  const scopeName = scope === 'world' ? 'World' : 'China';

  const tester = activeBeta(useBeta()) !== null;
  const parts = useMemo(() => [...(BETA_ON && tester ? [LEAGUES_PART] : []), ...OWN_PARTS], [tester]);
  const jumps = useJumps(parts);
  const { current, go } = jumps;
  const part = useRef<string | null>(null);
  useEffect(() => {
    part.current = current === parts[0].id ? null : current; // the first is the top of the page, where it opens anyway
  }, [current, parts]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // A Daily picked on the calendar was just left: the page opens where it was, at that day.
  const [backTo] = useState(() => dayLeft());
  // Before the page is drawn, or the first button is filled in for a moment.
  useLayoutEffect(() => {
    const day = backTo ? document.querySelector<HTMLElement>(`.daily-calendar [data-day="${backTo}"]`) : null;
    // The streak is in the Daily's part: that part, with the streak's own heading the one a screen reader is on.
    if (focus === 'streak') go('results-daily', false, document.getElementById('results-streak') ?? undefined);
    else if (focus) go(`results-${focus}`);
    else if (day) go('results-daily', false, day);
    else if (wasReading && wasReading.scope !== scope && document.getElementById(wasReading.part)) go(wasReading.part);
    else headingRef.current?.focus({ preventScroll: true });
    return () => {
      wasReading = part.current ? { scope, part: part.current } : null;
      queueMicrotask(() => {
        wasReading = null; // only for a page that opens at once
      });
    };
  }, [focus, go, scope, backTo]);

  return (
    <main className="app-shell results">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Results
      </h1>
      <JumpBar parts={parts} {...jumps} />

      {BETA_ON ? <NameGate /> : null}
      {BETA_ON ? <LeaguesSection scope={scope} onNavigate={onNavigate} /> : null}
      {/* Opened at this part (an old link to Daily History or to the streak), it has no mark of its own: its thick rule is one already. */}
      <DailyPart title={`${scopeName} · Daily`} facts={daily}>
        {/* The streak: one for both maps. Its heading is for a screen reader, and for #/results/world/streak. */}
        <div className="streak-figures">
          <h3 id="results-streak" className="sr-only" tabIndex={-1}>
            Streak
          </h3>
          <dl className="results-stats">
            <div>
              <dt>Streak</dt>
              <dd>
                <Icon name="flame" /> {streak} {streak === 1 ? 'day' : 'days'}
              </dd>
              {longest > 0 ? <dd className="meta">longest {longest}</dd> : null}
            </div>
            <div>
              <dt>Freezes</dt>
              <dd>
                <Icon name="snowflake" /> {freezes} of {MAX_FREEZES}
              </dd>
              {covered.length ? <dd className="meta">{covered.length} in use</dd> : null}
            </div>
            <div>
              <dt>Next freeze</dt>
              <dd>{freezeIn === null ? (freezes >= MAX_FREEZES ? 'Full' : '—') : `In ${freezeIn} ${freezeIn === 1 ? 'day' : 'days'}`}</dd>
            </div>
          </dl>
          <p className={playedToday ? 'meta streak-today done' : 'meta streak-today'}>
            {playedToday ? 'Today counts: done.' : covered.length ? coveringNote(covered, freezes, utcToday) : streak > 0 ? 'Play today’s Daily or a Review to keep it going.' : 'Play today’s Daily to start a streak.'}
          </p>
        </div>
        <DailyCalendar
          scope={scope}
          days={daily.days}
          today={utcToday}
          counted={counted}
          frozen={frozen}
          openAt={backTo}
          help={
            // Wording approved by WM, 22 Dec 2026.
            <SheetButton label="?" title="Freezes" className="help-toggle" buttonProps={{ 'aria-label': 'How freezes work' }}>
              <p>Every {FREEZE_EVERY} days you play in a streak earns a freeze. You can hold {MAX_FREEZES}.</p>
              <p>Miss a day and a freeze is used automatically: your streak is kept, but doesn’t grow.</p>
              <p>Days end at 00:00 UTC.</p>
              <p>League streaks don’t use freezes.</p>
            </SheetButton>
          }
          onNavigate={onNavigate}
        />
      </DailyPart>

      <section className="results-card results-part" aria-labelledby="results-level" data-focus={focus === 'level' || undefined}>
        <h2 id="results-level">Level</h2>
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

      <section className="results-card results-part" aria-labelledby="results-skills">
        <div className="results-card-head">
          <h2 id="results-skills">{scopeName} · skills</h2>
          {/* Wording approved by WM, 18 Dec 2026. Opening it isn't one of the beta's records (a decision left for the launch). */}
          <SheetButton label="?" title="Skills" className="help-toggle" buttonProps={{ 'aria-label': 'How skills work' }}>
            <p>
              <strong>One bar per kind of question answered:</strong> Outline, Location, Capital, Population, Area, Chinese name.
            </p>
            <p>
              <strong>The percentage</strong> is your average score per question, out of full marks.
            </p>
            <p>
              <strong>The small number</strong> is the total number of questions answered, skipped ones included.
            </p>
            <p>
              A hint takes {Math.round((HINT_COST / ROUND_MAX) * 100)}% off that question; a skipped question scores 0.
            </p>
            <p>
              Free Practice, the Daily, Pinpoint, Review and Silhouette count. Quick Pick, Size Off and Characters don’t: Quick Pick and Size Off are
              picks, which are easier than recalling.
            </p>
            <p>World and 中国 each have their own skills.</p>
            <p>The row underneath shows rounds finished in each game on this map.</p>
            <p>Settings › Reset your skills clears one map’s averages; level, streak and history stay.</p>
          </SheetButton>
        </div>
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
          <p className="meta">Play Free Practice or the Daily to see how you do in each kind of question.</p>
        )}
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

      <StampsPart title={`${scopeName} · stamps`} scope={scope} passport={passport} />

      <section className="results-card results-part" aria-labelledby="results-history">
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
                      {historyNote(h) && h.mode !== 'bigger' && h.mode !== 'choice' ? <span className="meta"> · {historyNote(h)}</span> : null}
                    </span>
                    <span className="history-score">{historyScore(h)}</span>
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
    </main>
  );
};
