// Settings (WM's usability plan, item 10, 16 Dec 2026), in the order of a phone's own settings (WM chose it from eight
// drawn, 26 Dec 2026): who you are, what you choose, a copy of your progress, help and about, and last what can't be
// undone, with the version under it. Opened by the gear in the top bar, and by the "beta" mark on Play. Nothing here
// depends on World or 中国, so the page has no switch for them.
import { ReactNode, useEffect, useReducer, useRef, useState } from 'react';
import { OFFLINE_MESSAGE } from '../api/client';
import type { Route } from '../app/router';
import { policyLink } from '../beta/policy';
import { APP_VERSION } from '../beta/records';
import { betaStatus, LATER_KEY, useBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { listNames } from '../engine/facts';
import { MODE_LABEL } from '../engine/results';
import { clearProgress, loadProgress, loadSettings, onSettingsChange, saveSettings, START_GAMES, StartGame } from '../store/progress';
import type { GeoScope } from '../types';
import { BetaSheet } from '../ui/BetaSheet';
import { ChangeName } from '../ui/ChangeName';
import { LeaveBeta } from '../ui/LeaveBeta';
import { setMeasure, useMeasure } from '../ui/measure';
import { NameGate } from '../ui/NameGate';
import { ProgressFile } from '../ui/ProgressFile';
import { isOffline } from '../ui/Recovery';
import { Segmented } from '../ui/Segmented';
import { GoButton, GoLink, Setting } from '../ui/SettingRow';
import { setSoundOn, useSoundOn } from '../ui/sound';
import { Switch } from '../ui/Switch';
import { FeedbackRow } from '../ui/TesterNote';
import './results.css';
import './settings.css';

/** A part of the page: a small label over its card of rows, as "The games" stands over the games. */
const Group = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section className="group" aria-labelledby={id}>
    <h2 className="group-label" id={id}>
      {title}
    </h2>
    <div className="results-card settings-card">{children}</div>
  </section>
);

/** The games with a start screen, in the Games page's order; one added later follows them. */
const GAMES_ORDER: StartGame[] = ['classic', 'pinpoint', 'choice', 'bigger', 'flight', 'silhouette', 'characters', 'review'];
const INTRO_GAMES: StartGame[] = [...GAMES_ORDER, ...START_GAMES.filter((game) => !GAMES_ORDER.includes(game))];

/**
 * Which games show how to play before a round, and a switch for each: what "Skip this screen next time" sets on a
 * game's start screen (ui/StartScreen.tsx). Until 26 Dec 2026 the page could only bring them all back.
 */
const Instructions = () => {
  const [open, setOpen] = useState(false);
  const skip = loadSettings().skipStart;
  const off = INTRO_GAMES.filter((game) => skip?.[game]);
  return (
    <GoButton
      name="Instructions before a game"
      about={off.length ? `Off for ${listNames(off.map((game) => MODE_LABEL[game]))}` : 'On for every game'}
      onClick={() => setOpen(true)}
    >
      <BetaSheet open={open} title="Instructions before a game" onClose={() => setOpen(false)}>
        <p>Each game starts with a screen that says how to play it. Switch it off for a game to go straight in.</p>
        <div className="switch-list">
          {INTRO_GAMES.map((game) => (
            <div className="switch-row" key={game}>
              <span>{MODE_LABEL[game]}</span>
              <Switch label={MODE_LABEL[game]} on={!skip?.[game]} onChange={(on) => saveSettings({ skipStart: { [game]: !on } })} />
            </div>
          ))}
        </div>
      </BetaSheet>
    </GoButton>
  );
};

/**
 * One of the site's own pages, outside the app: How to play and About. They are not in the offline copy, so with no
 * connection the row says so and the app stays open.
 */
const SitePage = ({ name, about, href }: { name: string; about?: string; href: string }) => {
  const [unreached, setUnreached] = useState(false);
  return (
    <GoLink
      name={name}
      about={about}
      href={href}
      said={
        unreached ? (
          <span className="setting-done" role="alert">
            {OFFLINE_MESSAGE}
          </span>
        ) : null
      }
      onClick={(event) => {
        if (!isOffline()) return;
        event.preventDefault();
        setUnreached(true);
      }}
    />
  );
};

type MapRow = { scope: GeoScope; name: string; local?: string };
const MAPS: MapRow[] = [
  { scope: 'world', name: 'World' },
  { scope: 'china', name: 'China', local: '中国' },
];

/**
 * The average scores under Skills on Results, for one map. Called "Reset World progress" until 16 Dec 2026, though it
 * never touched the rest. One button; with rounds on both maps, its window asks which. `maps`: those with rounds to
 * reset. `done`: what the last reset said, which stands in the row once its button has gone.
 */
const ResetSkills = ({ maps, done, onSaid }: { maps: MapRow[]; done: string; onSaid: (said: string) => void }) => {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<GeoScope>('world');
  const doneRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus(); // where the button that opened the window has gone, the focus is put here
  }, [done]);
  const map = maps.find((item) => item.scope === scope) ?? maps[0];
  return (
    <Setting
      name="Reset your skills"
      about={
        <>
          <p className="meta">Average scores start again. Your level, streak, stamps and history stay.</p>
          {done ? (
            <p className="setting-done" role="status" tabIndex={-1} ref={doneRef}>
              {done}
            </p>
          ) : null}
        </>
      }
    >
      {map ? (
        <button
          type="button"
          className="mini-button danger"
          aria-label="Reset your skills"
          onClick={() => {
            onSaid(''); // what the last one said goes, as this one is asked
            setScope(maps[0].scope);
            setOpen(true);
          }}
        >
          Reset
        </button>
      ) : null}
      <BetaSheet open={open} title={maps.length > 1 ? 'Reset your skills?' : `Reset your ${map?.name} skills?`} onClose={() => setOpen(false)} noClose role="alertdialog">
        {maps.length > 1 ? (
          <Segmented
            className="sheet-seg"
            label="World or China"
            value={map?.scope ?? 'world'}
            options={maps.map((item) => [
              item.scope,
              item.local ? (
                <>
                  <span className="sr-only">{item.name} </span>
                  <span lang="zh-Hans" className="cjk">
                    {item.local}
                  </span>
                </>
              ) : (
                item.name
              ),
            ])}
            onChange={setScope}
          />
        ) : null}
        <p>
          Your average score for each kind of question starts again for {map?.name}. Your level, streak, stamps and history stay. This can’t be undone.
        </p>
        <div className="actions-row side-by-side">
          <button
            type="button"
            className="button danger"
            onClick={() => {
              if (!map) return;
              clearProgress(map.scope);
              setOpen(false);
              onSaid(`${map.name} skills reset.`);
            }}
          >
            Reset {map?.name} skills
          </button>
          <button type="button" className="button secondary" data-autofocus onClick={() => setOpen(false)}>
            Keep them
          </button>
        </div>
      </BetaSheet>
    </Setting>
  );
};

/** Asked again about a changed text, and chose Not now: the way back to reading it. */
const ReadChanges = () => (
  <Setting name="What the beta test records has changed" about={<p className="meta">Nothing is sent until you’ve read it.</p>}>
    <button
      type="button"
      className="mini-button"
      aria-label="Read what’s changed"
      onClick={() => {
        try {
          sessionStorage.removeItem(LATER_KEY);
        } catch {
          // shown on the next launch instead
        }
        window.location.reload();
      }}
    >
      Read
    </button>
  </Setting>
);

export const Settings = ({ onNavigate }: { onNavigate: (route: Route) => void }) => {
  const soundOn = useSoundOn();
  const measure = useMeasure();
  const beta = useBeta();
  const status = BETA_ON ? betaStatus(beta) : 'unasked';
  // What's read from the store as the page draws: again after a change here, in another tab, or by an import.
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = onSettingsChange(refresh);
    window.addEventListener('storage', refresh);
    return () => {
      off();
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  // Nothing to reset until a round is played: the row is left out till then, and stays to say what a reset did.
  const [resetDone, setResetDone] = useState('');
  const resettable = MAPS.filter(({ scope }) => loadProgress(scope).roundsPlayed > 0);
  const resets = resettable.length > 0 || resetDone !== '';
  const deletes = status !== 'unasked';

  return (
    <main className="app-shell settings">
      {status === 'joined' ? <NameGate /> : null}
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Settings
      </h1>

      {/* Over everything: a changed beta text waiting to be read, then the player's name. No name until a league is
          started or joined (WM, 20 Dec 2026): nothing to show or change before then. */}
      {status === 'outdated' ? (
        <Group id="settings-beta" title="Beta test">
          <ReadChanges />
        </Group>
      ) : status === 'joined' && beta?.name ? (
        <Group id="settings-player" title="Player">
          <Setting name="Player name" about={<p className="meta">{beta.name}</p>}>
            <ChangeName name={beta.name} />
          </Setting>
        </Group>
      ) : null}

      <Group id="settings-preferences" title="Preferences">
        <Setting name="Sound">
          <Switch label="Sound" on={soundOn} onChange={setSoundOn} />
        </Setting>
        <Setting name="Measurements" about={<p className="meta">Areas and distances</p>}>
          <Segmented
            label="Measurements"
            value={measure}
            options={[
              ['metric', 'Metric'],
              ['imperial', 'Imperial'],
            ]}
            onChange={setMeasure}
          />
        </Setting>
        <Instructions />
      </Group>

      <ProgressFile onImported={refresh} />

      <Group id="settings-help" title="Help and about">
        <SitePage name="How to play" about="The Daily and every game" href="/how-to-play" />
        {status === 'joined' ? <FeedbackRow /> : null}
        <SitePage name="About EarthQuiz" href="/about" />
        {BETA_ON ? (
          <GoLink
            name="Data policy"
            href="#/beta"
            onClick={(event) => {
              event.preventDefault();
              policyLink('awards');
              onNavigate({ name: 'beta' });
            }}
          />
        ) : null}
      </Group>

      {resets || deletes ? (
        <Group id="settings-delete" title={resets && deletes ? 'Reset and delete' : deletes ? 'Delete' : 'Reset'}>
          {resets ? (
            <ResetSkills
              maps={resettable}
              done={resetDone}
              onSaid={(said) => {
                setResetDone(said);
                refresh();
              }}
            />
          ) : null}
          {deletes ? (
            <Setting name="Delete everything" about={<p className="meta">Your scores, name, leagues and records of play on the server, and all your progress on this device.</p>}>
              <LeaveBeta variant="small" />
            </Setting>
          ) : null}
        </Group>
      ) : null}

      {/* The release, without the commit that the beta's records add to it. */}
      <p className="version">Version {APP_VERSION.split('+')[0]}</p>
    </main>
  );
};
