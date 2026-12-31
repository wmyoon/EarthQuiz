// Passport: every stamped place, painted on the globe (World) or the map (China), and a medal per region
// from the last 10 answers there. The region list carries everything in text; the picture is decorative.
//
// Progress design (WM, 7 Dec 2026: "What does 'gold' refer to?"): every region is in view at once, as a
// row under labelled columns: stamps (for keeps) as "12/46" with a bar in the stamp colour, and the
// last 10 answers as a share of full marks with the medal it earns. A key under the rows says what each
// medal takes, and a row opens the region's details: every place in it as a stamp, earned, started or not yet, what the
// next medal needs, and a way to play it. Stamps lead because they only grow; the medal follows recent answers, and says so.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { MEDAL_PERCENT, MEDAL_WINDOW, MEDALS, nextMedal, percentOfFull, RegionStanding, regionStandings, stampsNewestFirst, startedIds, stampedIds } from '../engine/passport';
import { loadRegistry } from '../lib/registry';
import { difficultiesOf } from '../engine/difficulty';
import { type Tier, TIER_LABEL } from '../engine/pinpoint';
import { pinpointTierIn, setDifficulty } from '../store/difficulty';
import { DifficultyDialog } from './DifficultyDialog';
import { shortEnglishName } from '../lib/strings';
import { Postmark, tiltOf } from '../ui/Postmark';
import { StampRow } from '../ui/StampRow';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import { loadPassport } from '../store/progress';
import { GeoRegistryBundle, GeoScope } from '../types';
import { token } from '../ui/theme';
import { AlbersPainted } from './AlbersPainted';
import { MiniGlobe } from './MiniGlobe';
import { SheetButton } from '../ui/Sheet';
import { untilReloaded } from '../ui/Recovery';

const PaintedGlobe3D = lazy(() => import('./PaintedGlobe3D').then(untilReloaded));
const MEDAL_LABEL = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' } as const;

type Props = { scope: GeoScope; onNavigate: (route: Route) => void };

/** Started places named on the screen itself; the regions' own sheets name them all. */
const NAMED = 8;

/** A thin bar: the share of a region's places stamped, then, in the lighter colour, started. */
const Bar = ({ done, started, of }: { done: number; started: number; of: number }) => (
  <span className="stamp-bar" aria-hidden="true">
    {done ? <span style={{ width: `${(100 * done) / of}%` }} /> : null}
    {started ? <span className="stamp-bar-started" style={{ width: `${(100 * started) / of}%` }} /> : null}
  </span>
);

/**
 * Every place in a region as a stamp (WM, 28 Dec 2026: version F of the mock-ups): the stamped ones, the newest first, then
 * the started, then the rest by name. The key names only the kinds on show, and is for the eye: each stamp says its own.
 */
const RegionStamps = ({ stamped, started, rest }: { stamped: Array<{ name: string; day: string }>; started: string[]; rest: string[] }) => (
  <>
    {started.length || rest.length ? (
      <p className="stamp-key" aria-hidden="true">
        <span className="stamp-key-stamped">Stamped</span>
        {started.length ? <span className="stamp-key-started">Started</span> : null}
        {rest.length ? <span className="stamp-key-none">Not yet</span> : null}
      </p>
    ) : null}
    <ul className="stamp-grid">
      {[
        ...stamped.map((s, i) => <Postmark key={s.name} name={s.name} day={s.day} tilt={tiltOf(i)} />),
        ...started.map((name) => <Postmark key={name} name={name} started tilt={0} />),
        ...rest.map((name) => <Postmark key={name} name={name} tilt={0} />),
      ].map((stamp) => (
        <li key={stamp.key}>{stamp}</li>
      ))}
    </ul>
  </>
);

/** One row, read out whole: "Europe: 12 of 46 stamped, 3 started. Gold medal: last 10 answers average 94%." */
const rowLabel = (s: RegionStanding): string => {
  const stamps = `${s.label}: ${s.stamps} of ${s.places} stamped${s.started ? `, ${s.started} started` : ''}.`;
  if (s.answers < MEDAL_WINDOW || s.average === null) {
    return `${stamps} ${s.answers ? `${s.answers} of the ${MEDAL_WINDOW} answers a medal needs so far.` : `No answers yet: a medal needs ${MEDAL_WINDOW}.`}`;
  }
  return `${stamps} ${s.medal ? `${MEDAL_LABEL[s.medal]} medal` : 'No medal'}: last ${MEDAL_WINDOW} answers average ${percentOfFull(s.average)}%.`;
};

/** Where the region's medal stands and what the next one takes. */
const medalSentence = (s: RegionStanding): string => {
  if (s.answers < MEDAL_WINDOW || s.average === null) {
    const left = MEDAL_WINDOW - s.answers;
    return `A medal comes from your last ${MEDAL_WINDOW} answers in a region. You have ${s.answers} here so far: ${left} more ${left === 1 ? 'answer' : 'answers'} for a medal.`;
  }
  const pct = percentOfFull(s.average);
  const next = nextMedal(s.medal);
  const now = s.medal
    ? `${MEDAL_LABEL[s.medal]} medal: your last ${MEDAL_WINDOW} answers here average ${pct}% of full marks (${MEDAL_LABEL[s.medal].toLowerCase()} is ${MEDAL_PERCENT[s.medal]}% or more).`
    : `No medal yet: your last ${MEDAL_WINDOW} answers here average ${pct}% of full marks.`;
  const then = next ? ` ${MEDAL_LABEL[next]} needs ${MEDAL_PERCENT[next]}%.` : '';
  return `${now}${then} It follows your recent answers, so it can go up or down.`;
};

/**
 * The foot of a region's page: Pinpoint in that region. It plays at the difficulty the player is at, the one Games
 * shows, or at the nearest the region has; that difficulty stands on a button beside Play, which opens the list Games
 * opens, with the region's own counts (WM, 30 Dec 2026). So it can be seen and changed here, also by someone who has
 * ticked "Skip this screen next time" and never sees Pinpoint's window. (Until then Play always asked for Easy.)
 * A press in the list is kept at once, as on Games: it is the player's one difficulty for Pinpoint on this map.
 */
const RegionPlay = ({ scope, region, label, onPlay }: { scope: GeoScope; region: string; label: string; onPlay: (tier: Tier) => void }) => {
  const [listed, setListed] = useState(false);
  // Counted up by a press in the list, so that the button is drawn again with what was pressed.
  const [, setPressed] = useState(0);
  const tier = pinpointTierIn(scope, region);
  const name = TIER_LABEL[scope][tier];
  return (
    <div className="region-play">
      {/* The secondary button is on the left and Play, the one that goes on, on the right. Named as a difficulty's button is on Games. */}
      <button type="button" className="button secondary region-play-level" aria-label={`${name}, Pinpoint difficulty`} aria-haspopup="dialog" onClick={() => setListed(true)}>
        {name}
        <span className="mode-tile-difficulty-mark" aria-hidden="true">
          ▾
        </span>
      </button>
      <button type="button" className="button primary" onClick={() => onPlay(tier)}>
        Play Pinpoint: {label}
      </button>
      {listed ? (
        <DifficultyDialog
          game="pinpoint"
          name="Pinpoint"
          scope={scope}
          value={tier}
          options={difficultiesOf('pinpoint', scope, region)}
          onChange={(code) => {
            setDifficulty('pinpoint', scope, code);
            setPressed((n) => n + 1);
          }}
          onClose={() => setListed(false)}
        />
      ) : null}
    </div>
  );
};

export const Passport = ({ scope, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  // The picture's window: the full width, and the height the summary and the regions leave (Phase 4: no page scroll).
  const stage = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(340);
  const [height, setHeight] = useState(220);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const measure = (): void => {
      setWidth(Math.max(120, el.clientWidth));
      setHeight(Math.max(120, el.clientHeight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // The stage appears once the registry has loaded; observed from then on, not anew each render (audit C-07).
  }, [registry]);
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed, setFailed] = useState(false);
  const [passport, setPassport] = useState(() => loadPassport());

  useEffect(() => {
    let alive = true;
    Promise.all([loadRegistry(scope), scope === 'world' ? loadGlobe('world') : Promise.resolve(null)])
      .then(([bundle, s]) => {
        if (!alive) return;
        setRegistry(bundle);
        setShapes(s);
      })
      .catch(() => alive && setFailed(true));
    // Another tab may finish a round while this one is open.
    const onStorage = (): void => setPassport(loadPassport());
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.removeEventListener('storage', onStorage);
    };
  }, [scope]);

  const stamped = useMemo(() => stampedIds(passport, scope), [passport, scope]);
  const standings = useMemo(() => (registry ? regionStandings(passport, scope, registry.units) : []), [passport, scope, registry]);
  const stampColour = useMemo(() => token('--color-stamp', '#990f3d'), []);
  const started = useMemo(() => startedIds(passport, scope), [passport, scope]);
  const startedColour = useMemo(() => token('--color-started', '#d56c92'), []);
  const fills = useMemo(
    () => new Map([...started.map((id) => [id, startedColour] as const), ...[...stamped].map((id) => [id, stampColour] as const)]),
    [started, startedColour, stamped, stampColour],
  );
  // Not the Pinpoint flat-map choice (WM, 9 Dec 2026): that's where you answer, and Passport has no flat map of
  // the world, so choosing it to find Tajikistan left Passport a still picture until "Use the globe" in Pinpoint.
  const use3d = useMemo(() => scope === 'world' && !prefersReducedMotion() && hasWebGL() && !isLowPower(), [scope]);
  // Face the stamps (before the first one, the started places): the mean of their label points (on a unit vector, so it works across the date line).
  const centre = useMemo(() => {
    const facing = stamped.size ? stamped : new Set(started);
    const pts = (registry?.units ?? []).filter((u) => facing.has(u.id)).map((u) => u.labelPoint);
    if (!pts.length) return { lat: 20, lng: 10 };
    const r = Math.PI / 180;
    let x = 0, y = 0, z = 0;
    for (const p of pts) {
      x += Math.cos(p.lat * r) * Math.cos(p.lng * r);
      y += Math.cos(p.lat * r) * Math.sin(p.lng * r);
      z += Math.sin(p.lat * r);
    }
    return { lat: Math.atan2(z, Math.hypot(x, y)) / r, lng: Math.atan2(y, x) / r };
  }, [registry, stamped, started]);
  const drawnGlobe = <MiniGlobe scope="world" centre={centre} size={Math.min(width, height)} fills={fills} draggable glow />;
  const names = useMemo(() => new Map(registry?.units.map((u) => [u.id, shortEnglishName(u.name)])), [registry]);
  const nameOf = (id: string): string => names.get(id) ?? id;
  // The newest stamps first, each with the UTC day it was earned, drawn as postmarks (WM, 21 Dec 2026).
  const stamps = useMemo(() => stampsNewestFirst(passport, scope, (id) => names.get(id) ?? id), [passport, scope, names]);
  const unitCount = registry?.units.length ?? 0;
  const word = scope === 'world' ? 'countries and territories' : 'divisions';

  return (
    <main className="app-shell passport-screen screen-fit">
      <header className="page-head passport-head">
        <h1 className="page-title">{scope === 'world' ? 'World' : 'China'} Passport</h1>
        {/* The swatch is the key for the painted places and the region bars alike. */}
        <p className="meta">
          <span className="legend-swatch" aria-hidden="true" style={{ background: stampColour }} />
          {stamped.size}
          {unitCount ? ` of ${unitCount}` : ''} stamped
          {started.length ? (
            <span className="passport-started-count">
              <span className="legend-swatch" aria-hidden="true" style={{ background: startedColour }} />
              {started.length} started
            </span>
          ) : null}
        </p>
        <SheetButton label="How it works" title="Stamps and medals" help="passport">
          <p>
            <strong>Stamps</strong> are for keeps. A place is stamped once you’ve answered it well (right, with no hint: the
            exact answer, or a pin inside or right by the border) in <strong>two kinds of question on two different days</strong>. After
            the first of those answers it counts as started, in the lighter colour.
          </p>
          <p>
            <strong>Medals</strong> show how you’re doing now. Each region’s medal comes from your last {MEDAL_WINDOW} answers
            there, as a share of full marks: {MEDALS.map((m) => `${MEDAL_LABEL[m.medal].toLowerCase()} for ${MEDAL_PERCENT[m.medal]}% or more`).join(', ')}. It
            follows your recent answers, so it can go up or down.
          </p>
          <p>Free Practice, the Daily, Pinpoint, Review and Silhouette all count. Quick Pick doesn’t: picking from four is easier than recalling.</p>
        </SheetButton>
      </header>

      {failed ? (
        <p className="card" role="alert">
          Couldn’t load the maps. Check the connection and reload.
        </p>
      ) : !registry ? (
        <p className="card" aria-live="polite">
          Loading…
        </p>
      ) : (
        <>
          <div className="passport-surface" ref={stage}>
            {scope === 'world' ? (
              use3d && shapes ? (
                <Suspense fallback={drawnGlobe}>
                  <PaintedGlobe3D fills={fills} focus={centre} width={width} height={height} />
                </Suspense>
              ) : (
                drawnGlobe
              )
            ) : (
              <AlbersPainted fills={fills} />
            )}
          </div>

          {/* Once there is a stamp: every one, as postmarks in a row that scrolls sideways (WM, 28 Dec 2026; the latest five
              until then), in place of the stamp rule and the
              places it would stamp next (WM, 15 Dec 2026), which are also in each region's sheet and in How it works. A
              small phone has no room for the postmarks with every region in view, so it keeps the rule (shell.css). */}
          {stamped.size ? (
            <StampRow stamps={stamps} className={scope === 'china' ? 'passport-latest passport-latest-china' : 'passport-latest'} />
          ) : null}
          <div className="passport-next">
            {started.length ? (
              <p className="passport-next-places">
                <strong>Started:</strong> {started.slice(0, NAMED).map(nameOf).join(', ')}
                {started.length > NAMED ? ` and ${started.length - NAMED} more` : ''}
              </p>
            ) : null}
            <p className="passport-next-rule">
              {started.length
                ? 'A second kind of question, on another day, stamps it.'
                : 'A stamp takes two correct answers: two kinds, two days.'}
            </p>
          </div>

          <section aria-labelledby="regions-heading" className="passport-regions-wrap">
            <h2 id="regions-heading" className="sr-only">
              By region
            </h2>
            <div className="region-row region-columns" aria-hidden="true">
              <span>Region</span>
              <span>Stamped</span>
              <span>Last {MEDAL_WINDOW} answers</span>
              <span />
            </div>
            <ul className="passport-regions">
              {standings.map((s) => (
                <li key={s.id}>
                  <SheetButton
                    className="region-row"
                    dialogClassName="region-sheet"
                    title={s.label}
                    // Read out as one sentence that starts with the region's name, so the name holds what's
                    // on screen (WCAG 2.5.3): "Europe: 12 of 46 stamped. Gold medal: last 10 answers average
                    // 94%." The cells are terse figures for the eye ("12/46", "3/10 so far").
                    label={
                      <>
                        <span className="region-name" aria-hidden="true">
                          {s.label}
                        </span>
                        <span className="region-stamps" aria-hidden="true">
                          <Bar done={s.stamps} started={s.started} of={s.places} />
                          <span className="region-count">
                            {s.stamps}/{s.places}
                          </span>
                        </span>
                        <span className="region-form" aria-hidden="true">
                          {s.answers < MEDAL_WINDOW || s.average === null ? (
                            <span className="region-pending">{s.answers ? `${s.answers}/${MEDAL_WINDOW} so far` : 'None yet'}</span>
                          ) : (
                            <>
                              {s.medal ? <span className={`medal medal-compact medal-${s.medal}`}>{MEDAL_LABEL[s.medal]}</span> : null}
                              <span>{percentOfFull(s.average)}%</span>
                            </>
                          )}
                        </span>
                        <span className="region-open" aria-hidden="true">
                          ›
                        </span>
                        <span className="sr-only">{rowLabel(s)}</span>
                      </>
                    }
                  >
                    {(close) => (
                      <div className="region-detail">
                        {/* Under the region's name and Close, and always in view as they are (WM, 28 Dec 2026). */}
                        <div className="region-top">
                          <p>
                            <strong>
                              {s.stamps} of {s.places}
                            </strong>{' '}
                            {word} stamped{s.started ? `, ${s.started} started` : ''}
                          </p>
                          <Bar done={s.stamps} started={s.started} of={s.places} />
                        </div>
                        <div className="region-scroll" role="group" aria-label={`${s.label} stamps`} tabIndex={0}>
                          <p>{medalSentence(s)}</p>
                          <RegionStamps
                            stamped={stamps.filter((st) => s.ids.includes(st.id))}
                            started={started.filter((id) => s.ids.includes(id)).map(nameOf)}
                            rest={s.ids.filter((id) => !stamped.has(id) && !started.includes(id)).map(nameOf).sort((a, b) => a.localeCompare(b))}
                          />
                        </div>
                        <RegionPlay
                          scope={scope}
                          region={s.id}
                          label={s.label}
                          onPlay={(tier) => {
                            close();
                            onNavigate({ name: 'pinpoint', scope, tier, region: s.id });
                          }}
                        />
                      </div>
                    )}
                  </SheetButton>
                </li>
              ))}
            </ul>
            {/* What a medal takes, in view: a medal's name alone doesn't say (WM, 7 Dec 2026). */}
            <p className="medal-key">
              Medals:{' '}
              {MEDALS.map((m) => (
                <span key={m.medal} className={`medal medal-compact medal-${m.medal}`}>
                  {MEDAL_LABEL[m.medal]} {MEDAL_PERCENT[m.medal]}%+
                </span>
              ))}
            </p>
          </section>
        </>
      )}
    </main>
  );
};
