// Daily History (WM, 23 Dec 2026; package 8 of the Daily audit's plan): what a player's Dailies come to, and every past
// day in a month's calendar: its score, or the sign to play it. Opened from Results. All of it is read from this
// device's own store; nothing is sent.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cameFromDaily, FIRST_DAY, Route } from '../app/router';
import { DAILY_ROUNDS, utcDay } from '../engine/daily';
import { DailyDay, dailyFacts, shownAverage } from '../engine/dailyHistory';
import { dimensionLabel } from '../engine/questions';
import { streakFacts } from '../engine/results';
import { MARK_MAX, MEDAL_WORD } from '../engine/scoring';
import { dailyLabel } from '../engine/share';
import { utcDayOf } from '../lib/days';
import { formatNumber } from '../lib/strings';
import { loadDailyProgress, loadDayStreak, loadResultsData } from '../store/progress';
import type { GeoScope } from '../types';
import { Icon } from '../ui/Icon';
import { MedalDisc } from '../ui/ScoreChip';
import { DailyLinkDialog } from './DailyLinkDialog';
import { useFresh } from './DailyBanner';
import './results.css';
import './daily-history.css';

type Props = { scope: GeoScope; onNavigate: (route: Route) => void };

const MOST = DAILY_ROUNDS * MARK_MAX;
const MEDALS = ['great', 'good', 'close'] as const;
const TENS = ['0–9', '10–19', '20–29', '30–39', '40–49', '50'];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const dateText = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const shortDate = (day: string): string => dateText(day, { day: 'numeric', month: 'short' });
const monthOf = (day: string): string => day.slice(0, 7);
const shiftMonth = (month: string, by: number): string => monthOf(utcDayOf(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)));
const daysOf = (month: string): string[] => {
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};

/** The day last picked here, so the page opens where it was when its Daily is left. */
let picked: string | null = null;

/** Every day from the first one to today, a month at a time. */
const PastDailies = ({ scope, days, today, onNavigate }: Props & { days: DailyDay[]; today: string }) => {
  const back = useRef(cameFromDaily() ? picked : null);
  const [month, setMonth] = useState(() => monthOf(back.current ?? today));
  /** The day asked about, in the window that says what playing it means. */
  const [asked, setAsked] = useState<string | null>(null);
  const section = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const day = back.current;
    picked = null;
    back.current = null;
    if (!day) return;
    section.current?.scrollIntoView({ block: 'start' });
    section.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true });
  }, []);

  const done = new Map(days.map((d) => [d.day, d]));
  const all = daysOf(month);
  const lead = (new Date(`${all[0]}T00:00:00Z`).getUTCDay() + 6) % 7;
  const open = (day: string): void => {
    picked = day;
    if (done.has(day)) onNavigate({ name: 'daily', scope, day });
    else setAsked(day);
  };
  /** Said no: back to the day, for a keyboard or a screen reader (the window goes, and takes the focus with it). */
  const closeAsked = (): void => {
    const day = asked;
    setAsked(null);
    requestAnimationFrame(() => section.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true }));
  };

  const cell = (day: string) => {
    const date = (
      <span className="past-date" aria-hidden="true">
        {Number(day.slice(8))}
      </span>
    );
    if (day < FIRST_DAY || day > today) {
      return (
        <li key={day} className="past-day off" aria-hidden="true">
          {date}
        </li>
      );
    }
    const played = done.get(day);
    const name = `${dateText(day, { day: 'numeric', month: 'long' })}${day === today ? ', today' : ''}`;
    const look = `past-day${played ? ' done' : ''}${day === today ? ' today' : ''}`;
    // Played so long ago that only its score is kept: nothing to open.
    if (played && !played.answers) {
      return (
        <li key={day} className={look}>
          {date}
          <strong>
            <span className="sr-only">{name}: </span>
            {played.marks}
            <span className="sr-only"> out of {MOST}</span>
          </strong>
        </li>
      );
    }
    return (
      <li key={day}>
        <button
          type="button"
          className={look}
          data-day={day}
          aria-label={played ? `${name}: ${played.marks} out of ${MOST}. See answers` : `${name}: ${loadDailyProgress(scope, day) ? 'resume' : 'play'}`}
          onClick={() => open(day)}
        >
          {date}
          {played ? <strong>{played.marks}</strong> : <Icon name="play" />}
        </button>
      </li>
    );
  };

  return (
    <section className="results-card results-part past-dailies" aria-labelledby="past-dailies" ref={section}>
      <h2 id="past-dailies">Past Dailies</h2>
      <p className="meta">Play any day you missed, for practice XP. It doesn’t count for your streak.</p>
      <div className="past-month">
        <button type="button" className="past-turn" aria-label="The month before" disabled={month <= monthOf(FIRST_DAY)} onClick={() => setMonth(shiftMonth(month, -1))}>
          ‹
        </button>
        <h3 aria-live="polite">{dateText(all[0], { month: 'long', year: 'numeric' })}</h3>
        <button type="button" className="past-turn" aria-label="The month after" disabled={month >= monthOf(today)} onClick={() => setMonth(shiftMonth(month, 1))}>
          ›
        </button>
      </div>
      <div className="past-week" aria-hidden="true">
        {WEEKDAYS.map((name, i) => (
          <span key={i}>{name}</span>
        ))}
      </div>
      {/* The first day stands under its weekday, and the rest follow. */}
      <ol className="past-days" style={{ ['--lead' as string]: lead + 1 }}>
        {all.map(cell)}
      </ol>
      {asked ? <DailyLinkDialog scope={scope} day={asked} stays onClose={closeAsked} onNavigate={onNavigate} /> : null}
    </section>
  );
};

export const DailyHistory = ({ scope, onNavigate }: Props) => {
  // Read again when another tab plays, this one comes back into view, or the day ends (00:00 UTC).
  const [tick] = useFresh();
  const today = useMemo(() => utcDay(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = useMemo(() => loadResultsData(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts = useMemo(() => dailyFacts(data.dailies, scope), [data, scope]);
  const streak = useMemo(() => loadDayStreak(today), [today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const longest = Math.max(streak, streakFacts(data.streakBase, data.streakDays).longest);
  const { days, best, medals } = facts;
  const top = Math.max(1, ...facts.tens);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [toHeading] = useState(() => !cameFromDaily() || !picked);
  useLayoutEffect(() => {
    if (toHeading) headingRef.current?.focus({ preventScroll: true });
  }, [toHeading]);

  return (
    <main className="app-shell results daily-history">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Daily History
      </h1>
      {best ? (
        <>
          <section className="history-head" aria-label="Your Dailies">
            <p className="history-average">
              <strong>{facts.average}</strong> <span className="history-of">out of {MOST}</span> <span className="history-label">Average score</span>
            </p>
            <ul className="history-medals" aria-label="Medals won">
              {MEDALS.map((medal) => (
                <li key={medal}>
                  <MedalDisc medal={medal} /> <strong>{formatNumber(medals[medal])}</strong> {MEDAL_WORD[medal]}
                </li>
              ))}
            </ul>
          </section>
          <dl className="history-figures">
            <div>
              <dt>Best</dt>
              <dd>{best.marks}</dd>
              <dd className="meta">{best.number >= 1 ? `Daily ${dailyLabel(best.number, best.day)}` : shortDate(best.day)}</dd>
            </div>
            <div>
              <dt>Day streak</dt>
              <dd>{streak}</dd>
              <dd className="meta">longest {longest}</dd>
            </div>
            <div>
              <dt>Played</dt>
              <dd>{formatNumber(days.length)}</dd>
              <dd className="meta">since {shortDate(days[0].day)}</dd>
            </div>
          </dl>
          <section className="results-card results-part" aria-labelledby="history-kinds">
            <h2 id="history-kinds">Average answer, out of {MARK_MAX}</h2>
            <ul className="history-kinds">
              {facts.kinds.map(({ kind, average }) => {
                const { text, band } = shownAverage(average);
                return (
                  <li key={kind}>
                    <span>{dimensionLabel(kind)}</span>
                    <span className="history-bar" aria-hidden="true">
                      <i className={band} style={{ width: `${(average / MARK_MAX) * 100}%` }} />
                    </span>
                    <strong>{text}</strong>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="results-card results-part" aria-labelledby="history-tens">
            <h2 id="history-tens">
              Your {formatNumber(days.length)} {days.length === 1 ? 'result' : 'results'}, out of {MOST}
            </h2>
            <ol className="history-tens">
              {facts.tens.map((count, i) => (
                <li key={TENS[i]}>
                  {/* Read out as "30–39: 15". */}
                  <span className="history-tens-label">
                    {TENS[i]}
                    <span className="sr-only">: </span>
                  </span>
                  <strong>{count}</strong>
                  <i aria-hidden="true" className={count ? '' : 'none'} style={count ? { height: `${Math.max(4, (count / top) * 72)}px` } : undefined} />
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : (
        <p className="history-empty">Your average, your medals and your best day show here once you’ve finished a Daily.</p>
      )}
      <PastDailies scope={scope} days={days} today={today} onNavigate={onNavigate} />
    </main>
  );
};
