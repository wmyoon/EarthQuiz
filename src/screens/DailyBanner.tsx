// Today's Daily as a page's headline (WM, 22 Dec 2026): on Games above the list, and on Home above the globe.
// One copy, so the two pages can never say different things about the same Daily.
import { useEffect, useMemo, useState } from 'react';
import { isFirstDaily } from '../app/frontDoor';
import { Route } from '../app/router';
import { dailyNumber, formatCountdown, msUntilNextDaily, utcDay } from '../engine/daily';
import { dailySeconds, isBestDaily, perfectLine } from '../engine/dailyResult';
import { MARK_MAX, marksBestKey, marksOf, markText } from '../engine/scoring';
import { dailyLabel } from '../engine/share';
import { loadBest, loadDaily, loadDailyProgress, loadDayStreak, loadResultsData } from '../store/progress';
import { GeoScope } from '../types';

/**
 * A Daily has five questions, in the World and in 中国 alike (DAILY_ROUNDS: 中国 has six kinds of question, and each day
 * has five of them). A unit test holds the word to the number (scripts/tests/page.test.ts).
 */
export const DAILY_SAYS = 'Five questions. One go.';

/**
 * A number that changes when the saved progress may have: another tab changed it, this tab came back into view, or
 * the day rolled over at 00:00 UTC. A page reads its progress again when it does, so it never goes stale (N11). The
 * second value asks for that now.
 */
export const useFresh = (): [number, () => void] => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = (): void => setTick((value) => value + 1);
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key.startsWith('geofusion')) bump();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') bump();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', bump);
    window.addEventListener('pageshow', bump);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', bump);
      window.removeEventListener('pageshow', bump);
    };
  }, []);
  // Roll over to the new Daily at 00:00 UTC even if nothing else happens (Gate 1, round 5).
  useEffect(() => {
    const id = window.setTimeout(() => setTick((value) => value + 1), msUntilNextDaily() + 1000);
    return () => window.clearTimeout(id);
  }, [tick]);
  return [tick, () => setTick((value) => value + 1)];
};

/**
 * Time left to play today's Daily, to the second (WM, 9 Dec 2026), or until the next one once it is played (`next`;
 * `brief`: in fewer words). Ticks on its own, so Home doesn't re-render every second. Shown, not read out each second:
 * screen readers get a fixed line instead.
 */
const DailyCountdown = ({ next = false, brief = false }: { next?: boolean; brief?: boolean }) => {
  const [left, setLeft] = useState(() => msUntilNextDaily());
  useEffect(() => {
    const id = window.setInterval(() => setLeft(msUntilNextDaily()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <span className="daily-countdown" aria-hidden="true">
        {next ? `${brief ? 'Next in' : 'Next Daily in'} ${formatCountdown(left)}` : `${formatCountdown(left)} left`}
      </span>
      {next ? null : <span className="sr-only">Ends at midnight UTC</span>}
    </>
  );
};

/**
 * The day's one event: under a thick rule, claret until today's Daily is played, then ink (WM's signal of 9 Dec 2026,
 * when it was a border). The whole of it is the button. `tick` and `again` are the page's own (useFresh).
 */
export const DailyBanner = ({ scope, tick, again, onNavigate }: { scope: GeoScope; tick: number; again: () => void; onNavigate: (route: Route) => void }) => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const today = useMemo(() => utcDay(), [tick]);
  const dailyNo = dailyNumber(today);
  const dailyDone = useMemo(() => loadDaily(scope, today), [scope, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // A started Daily is kept in localStorage, so it shows as in progress in every tab (Gate 1, F2).
  const dailyInProgress = useMemo(() => (dailyDone ? null : loadDailyProgress(scope, today)), [dailyDone, scope, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until a first Daily is finished on this phone, the banner says what a Daily is (the audit's first-visit finding).
  const firstDaily = useMemo(() => isFirstDaily(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once played, what the day earned, in the small line (WM, 25 Dec 2026): the streak it kept going, from its second
  // day (one day is not yet a streak), and "New best" on the day this map's best was beaten.
  const streak = useMemo(() => (dailyDone ? loadDayStreak(today) : 0), [dailyDone, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const newBest = useMemo(
    () => Boolean(dailyDone) && isBestDaily(loadResultsData().dailies, scope, today, loadBest(marksBestKey(`daily:${scope}`))),
    [dailyDone, scope, today, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const playDaily = (): void => {
    // The day when tapped, not when the banner was drawn (a tab left open past 00:00 UTC).
    const now = utcDay();
    if (now !== today) {
      again();
      return;
    }
    onNavigate({ name: 'daily', scope, day: now, start: dailyInProgress ? 'resume' : 'new' });
  };
  return (
  <button
    type="button"
    // The day's one event, so it is the page's headline (WM, 22 Dec 2026): under a thick rule, claret until today's
    // Daily is played, then ink (WM's signal of 9 Dec 2026, when it was a border). The whole of it is the button.
    className={`feature-tile daily-card daily-band${dailyDone ? ' daily-done' : dailyInProgress ? ' daily-in-progress' : ''}`}
    onClick={dailyDone ? () => onNavigate({ name: 'daily', scope, day: today }) : playDaily}
  >
    <span className="feature-text">
      <span className="sr-only">{dailyDone ? 'Scorecard. See answers and share: ' : dailyInProgress ? 'Resume today’s challenge: ' : 'Play today’s challenge: '}</span>
      {dailyDone ? (
        <>
          {/* The score, and the wait for the next Daily: the small line says what the day earned, then counts down to
              tomorrow's (WM, 25 Dec 2026). The day's number and its five marks are on the scorecard a tap opens; both
              are still read out. */}
          <span className="daily-line">
            <span className="sr-only">Daily {dailyLabel(dailyNo, today)}. </span>
            {newBest ? (
              <>
                <span className="daily-best">New best</span>
                <span aria-hidden="true"> · </span>
                <span className="sr-only">. </span>
              </>
            ) : null}
            {streak > 1 ? (
              <span className={newBest ? 'daily-streak-too' : undefined}>
                <span className="daily-streak">{streak}-day streak</span>
                <span aria-hidden="true"> · </span>
                <span className="sr-only">. </span>
              </span>
            ) : null}
            {/* With a new best the line has three things to say, and the clock's words are the ones that give ("Next
                in", as the banner said until 25 Dec 2026): the line then fits a 360 px phone on the thousandth day of a
                streak. On a narrower one the streak is read out and not shown that day (home.css). */}
            <DailyCountdown next brief={newBest} />
          </span>
          {/* "17 out of 50", the last words smaller than the figure; a perfect day says so, with its time (WM, 23 Dec 2026). */}
          <span className="feature-title daily-result">
            {marksOf(dailyDone.scores) === dailyDone.scores.length * MARK_MAX ? (
              <strong className="daily-perfect">{perfectLine(dailySeconds(dailyDone))}</strong>
            ) : (
              <>
                <strong>{marksOf(dailyDone.scores)}</strong> <span className="daily-out-of">out of {dailyDone.scores.length * MARK_MAX}</span>
              </>
            )}
            <span className="sr-only">. Answers: {dailyDone.scores.map((v) => markText(v).replace(' · ', ', ')).join('; ')}</span>
          </span>
        </>
      ) : (
        <>
          <span className="daily-line">
            {/* Unfinished: say so plainly, in place of the clock (WM, 10 Dec 2026). */}
            {dailyInProgress ? (
              <strong className="daily-resume">
                Resume · Q{Math.min(dailyInProgress.index + 1, dailyInProgress.questions.length)} of {dailyInProgress.questions.length}
              </strong>
            ) : (
              <span>
                <span className="daily-new">
                  <span className="sr-only">(</span>New<span className="sr-only">)</span>
                </span>
                <DailyCountdown />
              </span>
            )}
          </span>
          <span className="feature-title">
            <span className="sr-only"> </span>Daily {dailyLabel(dailyNo, today)}
          </span>
          {firstDaily ? <span className="daily-says">{DAILY_SAYS}</span> : null}
        </>
      )}
    </span>
    {/* What a tap does, drawn as the screen's main button; the whole banner is the button, and its name already says it. */}
    <span className={dailyDone ? 'daily-go daily-go-done' : 'daily-go'} aria-hidden="true">
      {/* Scorecard (WM, 25 Dec 2026; "Answers, not Result" from 23 Dec): the result is already here, and a tap opens
          the day's five answers with the marks each won. */}
      {dailyDone ? 'Scorecard' : dailyInProgress ? 'Resume' : 'Play'}
    </span>
  </button>
  );
};
