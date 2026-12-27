// The calendar in the Daily's part of Results (WM, 27 Dec 2026). It is Daily History's calendar of past Dailies and
// Results' streak calendar as one: a month to a page, and each day says two things. This map's Daily: its marks, or
// the sign to play it; a perfect one is a yellow circle with its time. The streak: a pale gold band behind the days that
// counted, and a snowflake where a freeze covered one. The two are apart because a past Daily played late never
// counts, and a Review can count on a day with no Daily played.
import { ReactNode, useRef, useState } from 'react';
import { FIRST_DAY, pickDaily, Route } from '../app/router';
import { calendarWeeks, DailyDay, monthOf, shiftMonth } from '../engine/dailyHistory';
import { DAILY_MARKS, shortStopwatch, stopwatch } from '../engine/dailyResult';
import { shiftDay } from '../lib/days';
import { loadDailyProgress } from '../store/progress';
import type { GeoScope } from '../types';
import { Icon } from '../ui/Icon';
import { DailyLinkDialog } from './DailyLinkDialog';

type Props = {
  scope: GeoScope;
  /** This map's finished Dailies. */
  days: DailyDay[];
  /** Today, in UTC. */
  today: string;
  /** The UTC days that counted for the streak. */
  counted: Set<string>;
  /** Those a freeze covered, or is covering. */
  frozen: Set<string>;
  /** The day whose month it opens on: one picked here, come back to. Otherwise today's. */
  openAt?: string | null;
  /** The "?" about freezes, beside the key. */
  help: ReactNode;
  onNavigate: (route: Route) => void;
};

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const dateText = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

export const DailyCalendar = ({ scope, days, today, counted, frozen, openAt, help, onNavigate }: Props) => {
  const [month, setMonth] = useState(() => monthOf(openAt ?? today));
  /** The day asked about, in the window that says what playing it means. */
  const [asked, setAsked] = useState<string | null>(null);
  const calendar = useRef<HTMLDivElement | null>(null);
  const done = new Map(days.map((d) => [d.day, d]));
  /** Its Daily is opened: the way back from there is to this page, at this day. */
  const go = (day: string, route: Route): void => {
    if (route.name === 'daily') pickDaily(day);
    onNavigate(route);
  };
  const press = (day: string): void => {
    if (done.has(day)) go(day, { name: 'daily', scope, day });
    else setAsked(day);
  };
  /** Said no: back to the day, for a keyboard or a screen reader (the window goes, and takes the focus with it). */
  const closeAsked = (): void => {
    const day = asked;
    setAsked(null);
    requestAnimationFrame(() => calendar.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true }));
  };

  const cell = (day: string) => {
    // Before the first Daily or after today: its place in the week is kept, and nothing is drawn.
    if (day < FIRST_DAY || day > today) return <li key={day} aria-hidden="true" />;
    const played = done.get(day);
    const perfect = played?.marks === DAILY_MARKS;
    const seconds = perfect ? played.seconds : null;
    const time = seconds === null ? null : shortStopwatch(seconds);
    const froze = frozen.has(day) && !counted.has(day);
    const [before, after] = [shiftDay(day, -1), shiftDay(day, 1)];
    const name = `${dateText(day, { day: 'numeric', month: 'long' })}${day === today ? ', today' : ''}`;
    const score = `${played?.marks} out of ${DAILY_MARKS}${seconds === null ? '' : `, time ${stopwatch(seconds)}`}`;
    const streak = counted.has(day) ? '. Counted for your streak' : froze ? '. Covered by a freeze' : '';
    const look = [
      'past-day',
      day === today && 'today',
      counted.has(day) && 'counted',
      froze && 'froze',
      // Where the band is closed: it runs on into the next day that counted, over a week's end too.
      counted.has(day) && !counted.has(before) && 'starts',
      counted.has(day) && !counted.has(after) && 'ends',
      // The line through a freeze reaches the day after only once that day has kept the streak.
      froze && !counted.has(after) && !frozen.has(after) && 'ends',
    ]
      .filter(Boolean)
      .join(' ');
    const inside = (
      <>
        <span className="past-date" aria-hidden="true">
          {Number(day.slice(8))}
          {froze ? (
            <span className="past-freeze">
              <Icon name="snowflake" />
            </span>
          ) : null}
        </span>
        {perfect ? (
          <span className={time && time.length > 4 ? 'past-perfect long' : 'past-perfect'} aria-hidden="true">
            {time}
          </span>
        ) : played ? (
          <strong aria-hidden="true">{played.marks}</strong>
        ) : (
          <Icon name="play" />
        )}
      </>
    );
    // Played so long ago that only its score is kept: nothing to open.
    if (played && !played.answers) {
      return (
        <li key={day} className={look}>
          {inside}
          <span className="sr-only">
            {name}: {score}
            {streak}
          </span>
        </li>
      );
    }
    return (
      <li key={day}>
        <button
          type="button"
          className={look}
          data-day={day}
          aria-label={played ? `${name}: ${score}${streak}. See answers` : `${name}: ${loadDailyProgress(scope, day) ? 'resume' : 'play'}${streak}`}
          onClick={() => press(day)}
        >
          {inside}
        </button>
      </li>
    );
  };

  return (
    <div className="daily-calendar" ref={calendar}>
      <div className="past-month">
        <button type="button" className="past-turn" aria-label="The month before" disabled={month <= monthOf(FIRST_DAY)} onClick={() => setMonth(shiftMonth(month, -1))}>
          ‹
        </button>
        <h3 aria-live="polite">{dateText(`${month}-01`, { month: 'long', year: 'numeric' })}</h3>
        <button type="button" className="past-turn" aria-label="The month after" disabled={month >= monthOf(today)} onClick={() => setMonth(shiftMonth(month, 1))}>
          ›
        </button>
      </div>
      <div className="past-week" aria-hidden="true">
        {WEEKDAYS.map((name, i) => (
          <span key={i}>{name}</span>
        ))}
      </div>
      <ol className="past-days">{calendarWeeks(month, FIRST_DAY, today).flat().map(cell)}</ol>
      <div className="calendar-foot">
        {/* What the band, the snowflake and the circle mean. Each day's own name says it to a screen reader. */}
        <p className="meta calendar-key" aria-hidden="true">
          <span>
            <i className="key-counted" />
            counted for your streak
          </span>
          <span>
            <Icon name="snowflake" />
            freeze
          </span>
          <span>
            <i className="key-perfect" />
            50 out of 50, with your time
          </span>
        </p>
        {help}
      </div>
      {/* Wording approved by WM, 27 Dec 2026 (the first sentence; the others were Daily History's). */}
      <p className="meta calendar-note">Press a day you played to see its answers. Play any day you missed, for practice XP. It doesn’t count for your streak.</p>
      {asked ? <DailyLinkDialog scope={scope} day={asked} stays onClose={closeAsked} onNavigate={(route) => go(asked, route)} /> : null}
    </div>
  );
};
