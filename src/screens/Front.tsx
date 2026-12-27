// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// A cover, not a second menu: today's Daily and the globe, as large as the screen allows, and nothing else to choose.
// The globe is lit as the Earth is at that moment: day where the sun is up, night where it is down (board P15).
// Once today's Daily is played, the day's five places are marked on it, each in the colour of its answer's band
// (board P16; WM, 23 Dec 2026). The globe turns by hand (WM's yes of 23 Dec 2026; HeroGlobe.tsx): the place brought
// to the front is named under it as its row on the result names it, and a tap on its mark opens that answer's window
// here, over the globe (WM, 23 Dec 2026: going to the result page for it was too abrupt).
// Before it is begun, the World's globe is also something to play with: a touch of it begins the warm-up, a place to
// find on it, under the globe (WarmUp.tsx, approved by WM on 23 Dec 2026). It is not there until then, and it gives way
// to the day's five places: today's Daily is what the page is for. 中国's Home has none: its Daily is about provinces,
// which this globe doesn't draw. Left untouched for two seconds, that globe has "turn the globe" written under it by
// hand (TurnPrompt.tsx; WM, 27 Dec 2026).
// The games are on the Games page; no tab is lit here. It never scrolls (WM #1).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnswerDetail, AnswerRow, roundRows } from '../app/AnswerRows';
import { summaryFromDailyRecord } from '../app/roundEnd';
import { Route } from '../app/router';
import { FactsFile, loadFacts, peekFacts } from '../data/facts';
import { utcDay } from '../engine/daily';
import type { Measure } from '../lib/measure';
import { lightUnitsFromFacts } from '../lib/registry';
import { daylightView, subsolar } from '../lib/sun';
import { loadDaily, loadDailyProgress } from '../store/progress';
import { GeoScope, QuizDimension } from '../types';
import { useMeasure } from '../ui/measure';
import { ScoreChip } from '../ui/ScoreChip';
import { Sheet } from '../ui/Sheet';
import { DailyBanner, useFresh } from './DailyBanner';
import { marksFor, PlaceMark, PLACES_SAYS, viewOfPlaces } from './frontPlaces';
import { HeroGlobe } from './HeroGlobe';
import { TurnPrompt } from './TurnPrompt';
import { UpdateNotice } from './UpdateNotice';
import { useWarmUp } from './useWarmUp';
import { WarmUp } from './WarmUp';

/** 中国's globe faces China, by day or by night. */
const CHINA: [number, number] = [104, 33];
/** The World's is seen from this far north of the equator, as it always was. */
const WORLD_LAT = 22;

/**
 * Where the globe faces as it opens. The World's opens on the daylight, with dusk coming on at its eastern side
 * (src/lib/sun.ts): the old fixed view of Africa and Europe would be all night for half of every day. It then turns
 * all the way round, as before.
 */
const opening = (scope: GeoScope): [number, number] => (scope === 'china' ? CHINA : daylightView(subsolar(new Date()), WORLD_LAT));

/**
 * Where today's played Daily's places are (`places`), or null: before it is finished (a Daily under way would be
 * given away), and when they can't all be marked (frontPlaces.ts, marksFor). `played`: today's Daily is finished and
 * its places are kept, so marks are here or may be on their way. `tick` is the page's own (useFresh): the marks go
 * when the day rolls over.
 */
const usePlaces = (scope: GeoScope, tick: number): { places: PlaceMark[] | null; played: boolean } => {
  // The played Daily's places, scores and kinds of question as one line of text, so that nothing below runs again until one of them changes.
  const played = useMemo(() => {
    const daily = loadDaily(scope, utcDay());
    return daily && daily.unitIds.length ? `${daily.unitIds.join(' ')}|${daily.scores.join(' ')}|${daily.dimensions.join(' ')}` : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, tick]);
  const key = played ? `${scope}:${played}` : '';
  const marks = useMemo(() => {
    const [ids, scores, kinds] = played.split('|');
    // Each place's name is the one the games have for it, which is what the result's rows are written from.
    return (facts: FactsFile) =>
      marksFor(
        facts.units,
        ids.split(' '),
        (scores ?? '').split(' ').map(Number),
        (kinds ? kinds.split(' ') : []) as QuizDimension[],
        new Map(lightUnitsFromFacts(facts).map((unit) => [unit.id, unit.name])),
      );
  }, [played]);
  // The facts are often here already (the warm-up reads them): the marks are then in the globe's first picture.
  const atOnce = useMemo(() => {
    const facts = key ? peekFacts(scope) : null;
    return facts ? { of: key, points: marks(facts) } : null;
  }, [scope, key, marks]);
  const [found, setFound] = useState<{ of: string; points: PlaceMark[] | null } | null>(null);
  const [failed, setFailed] = useState('');
  const settled = atOnce ?? (found && found.of === key ? found : null);
  const done = settled !== null;
  // After a download that failed, each sign that the page is in use again (tick) is a reason to try once more.
  const again = !done && failed === key ? tick : 0;
  useEffect(() => {
    if (!key || done) return undefined;
    let alive = true;
    loadFacts(scope)
      .then((facts) => {
        if (alive) setFound({ of: key, points: marks(facts) });
      })
      .catch(() => {
        if (alive) setFailed(key); // no marks: the globe is whole without them
      });
    return () => {
      alive = false;
    };
  }, [scope, key, marks, done, again]);
  return { places: settled?.points ?? null, played: Boolean(key) };
};

/** Today's answer with this number (0 for the first), as its row on the Daily's result has it; null if it isn't kept. */
const answerOf = (scope: GeoScope, index: number, measure: Measure): AnswerRow | null => {
  const daily = loadDaily(scope, utcDay());
  const facts = peekFacts(scope); // here already: the marks were placed from it
  const result = daily && facts ? summaryFromDailyRecord(daily, lightUnitsFromFacts(facts), scope) : null;
  return result ? (roundRows(result.summary, measure)[index] ?? null) : null;
};

export const Front = ({ scope, onNavigate, focusOnMount = false }: { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean }) => {
  const [tick, again] = useFresh();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  const daylight = useMemo(() => opening(scope), [scope]);
  const { places, played } = usePlaces(scope, tick);
  // With the places marked, the World's globe turns to where the most of them are in view; 中国's already faces them.
  const centre = useMemo<[number, number]>(() => (places && scope === 'world' ? viewOfPlaces(places, WORLD_LAT) : daylight), [places, scope, daylight]);
  // The place in front on the globe, kept with the marks it is one of: new marks have none in front.
  const [front, setFront] = useState<{ of: PlaceMark[]; index: number } | null>(null);
  const onFront = useCallback((index: number | null) => setFront(index === null || !places ? null : { of: places, index }), [places]);
  const named = places && front && front.of === places ? places[front.index] : null;
  // Its mark tapped: that answer's window, the same as on the result, over the globe, which waits for it to close.
  const measure = useMeasure();
  const [answer, setAnswer] = useState<AnswerRow | null>(null);
  const onOpen = useCallback((index: number) => setAnswer(answerOf(scope, index, measure)), [scope, measure]);
  // The warm-up, until today's Daily is begun: one under way would have its Resume to compete with.
  const day = useMemo(() => utcDay(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const warmUp = useMemo(() => scope === 'world' && !loadDaily(scope, day) && !loadDailyProgress(scope, day), [scope, day, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const warm = useWarmUp(warmUp, day);
  return (
    <main className={`app-shell home play front screen-fit${warm.game ? ' front-warms' : ''}`}>
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Home: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <DailyBanner scope={scope} tick={tick} again={again} onNavigate={onNavigate} />
      {/* A picture to a screen reader and a keyboard, hidden from them (HeroGlobe.tsx), except while the warm-up can be
          played on it. Nothing is written under it before a touch (WM, 23 Dec 2026: a line saying it shows day and
          night was redundant), but that it can be turned, where turning it begins the warm-up (WM, 27 Dec 2026). Once
          the day's places are marked a line says what the marks are, or names the place in front as its row on the
          result does, and is hidden with the picture (the scorecard has all of it). */}
      <div className="front-stage">
        <UpdateNotice />
        <HeroGlobe centre={centre} lit places={places} onFront={onFront} onOpen={onOpen} held={answer !== null} drive={warm.driver} game={warm.game} />
        {/* A new day's warm-up is not begun, and has its prompt again. */}
        {warm.game ? <TurnPrompt key={day} attract={warm.attract} /> : null}
        {warm.game ? <WarmUp warm={warm} /> : null}
        {played ? (
          <p className={named?.name ? 'hero-caption front-says front-names' : 'hero-caption front-says'} aria-hidden="true">
            {/* Its room is kept, empty, for the moment it takes to learn where the places are, so the globe doesn't move when it comes. */}
            {named?.name ? (
              <>
                <ScoreChip score={named.score} drawn />
                <span className="front-name">
                  {named.kind ? (
                    <>
                      <strong>{named.kind}</strong> ·{' '}
                    </>
                  ) : null}
                  {named.name}
                </span>
              </>
            ) : places ? (
              PLACES_SAYS
            ) : (
              ''
            )}
          </p>
        ) : null}
      </div>
      {answer ? (
        <Sheet title={answer.title ?? answer.lead} dialogClassName="front-answer" onClosed={() => setAnswer(null)}>
          <AnswerDetail key={answer.key} row={answer} scope={scope} game="daily" />
        </Sheet>
      ) : null}
    </main>
  );
};
