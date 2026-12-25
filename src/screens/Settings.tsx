// Settings (WM's usability plan, item 10, 16 Dec 2026): what the player can choose, a copy of their progress, and the
// two things that delete. Opened by the gear in the top bar, and by the "beta" mark on Play. The name, the copy and
// leaving were at the foot of Results. Nothing here depends on World or 中国, so the page has no switch for them.
import { ReactNode, useEffect, useReducer, useRef, useState } from 'react';
import type { Route } from '../app/router';
import { policyLink } from '../beta/policy';
import { betaStatus, LATER_KEY, useBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { listNames } from '../engine/facts';
import { MODE_LABEL } from '../engine/results';
import { clearProgress, loadProgress, loadSettings, onSettingsChange, saveSettings, START_GAMES } from '../store/progress';
import type { GeoScope } from '../types';
import { BetaSheet } from '../ui/BetaSheet';
import { ChangeName } from '../ui/ChangeName';
import { LeaveBeta } from '../ui/LeaveBeta';
import { setMeasure, useMeasure } from '../ui/measure';
import { NameGate } from '../ui/NameGate';
import { ProgressFile } from '../ui/ProgressFile';
import { Segmented } from '../ui/Segmented';
import { setSoundOn, useSoundOn } from '../ui/sound';
import { FeedbackButton } from '../ui/TesterNote';
import './results.css';
import './settings.css';

/** One setting: its name and what it's about, with its control beside them. */
const Setting = ({ name, about, children }: { name: string; about?: ReactNode; children?: ReactNode }) => (
  <div className="setting">
    <div className="setting-text">
      <strong>{name}</strong>
      {about}
    </div>
    {children}
  </div>
);

/** Which games go straight in ("Skip this screen next time", ui/StartScreen.tsx), and one button to bring them all back. */
const HowToPlay = () => {
  const about = useRef<HTMLParagraphElement | null>(null);
  const skip = loadSettings().skipStart;
  const skipped = START_GAMES.filter((game) => skip?.[game]);
  return (
    <Setting
      name="Show instructions, before a game"
      about={
        <p className="meta" tabIndex={-1} ref={about}>
          {skipped.length ? `Skipped for ${listNames(skipped.map((game) => MODE_LABEL[game]))}` : 'No games skip them.'}
        </p>
      }
    >
      {skipped.length ? (
        <button
          type="button"
          className="mini-button"
          onClick={() => {
            saveSettings({ skipStart: Object.fromEntries(skipped.map((game) => [game, false])) });
            about.current?.focus(); // the button goes; what it did is said here
          }}
        >
          Show again
        </button>
      ) : null}
    </Setting>
  );
};

const MAPS: Array<{ scope: GeoScope; name: string; local?: string }> = [
  { scope: 'world', name: 'World' },
  { scope: 'china', name: 'China', local: '中国' },
];

/** The average scores under Skills on Results, for one map. Called "Reset World progress" until 16 Dec 2026, though it never touched the rest. */
const ResetSkills = ({ onReset }: { onReset: () => void }) => {
  const [asked, setAsked] = useState<(typeof MAPS)[number] | null>(null);
  const [done, setDone] = useState('');
  const doneRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus(); // the button that opened the window has gone
  }, [done]);
  const maps = MAPS.filter(({ scope }) => loadProgress(scope).roundsPlayed > 0);
  return (
    <Setting
      name="Reset your skills"
      about={
        <>
          <p className="meta">
            {maps.length || done ? 'Average scores start again. Your level, streak, stamps and history stay.' : 'Nothing to reset yet: your average scores start with your first round.'}
          </p>
          {done ? (
            <p className="setting-done" role="status" tabIndex={-1} ref={doneRef}>
              {done}
            </p>
          ) : null}
        </>
      }
    >
      {maps.length ? (
        <div className="mini-buttons">
          {maps.map((map) => (
            <button
              key={map.scope}
              type="button"
              className="mini-button danger"
              onClick={() => {
                setDone('');
                setAsked(map);
              }}
            >
              <span className="sr-only">Reset your skills: {map.local ? `${map.name} ` : ''}</span>
              {map.local ? (
                <span lang="zh-Hans" className="cjk">
                  {map.local}
                </span>
              ) : (
                map.name
              )}
            </button>
          ))}
        </div>
      ) : null}
      <BetaSheet open={asked !== null} title={`Reset your ${asked?.name} skills?`} onClose={() => setAsked(null)} noClose role="alertdialog">
        <p>
          Your average score for each kind of question starts again for {asked?.name}. Your level, streak, stamps and history stay. This can’t be undone.
        </p>
        <div className="actions-row side-by-side">
          <button
            type="button"
            className="button danger"
            onClick={() => {
              if (!asked) return;
              clearProgress(asked.scope);
              setDone(`${asked.name} skills reset.`);
              setAsked(null);
              onReset();
            }}
          >
            Reset {asked?.name} skills
          </button>
          <button type="button" className="button secondary" data-autofocus onClick={() => setAsked(null)}>
            Keep them
          </button>
        </div>
      </BetaSheet>
    </Setting>
  );
};

/** Asked again about a changed text, and chose Not now: the way back to reading it. */
const ReadChanges = () => (
  <div className="setting">
    <p className="setting-text">What the beta test records has changed. Nothing is sent until you’ve read it.</p>
    <button
      type="button"
      className="mini-button"
      onClick={() => {
        try {
          sessionStorage.removeItem(LATER_KEY);
        } catch {
          // shown on the next launch instead
        }
        window.location.reload();
      }}
    >
      Read what’s changed
    </button>
  </div>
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

  return (
    <main className="app-shell settings">
      {status === 'joined' ? <NameGate /> : null}
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Settings
      </h1>

      <section className="results-card settings-card" aria-label="Your choices">
        <Setting name="Sound">
          <Segmented
            label="Sound"
            value={soundOn ? 'on' : 'off'}
            options={[
              ['on', 'On'],
              ['off', 'Off'],
            ]}
            onChange={(value) => setSoundOn(value === 'on')}
          />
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
        <HowToPlay />
        {/* No name until a league is started or joined (WM, 20 Dec 2026): nothing to show or change before then. */}
        {status === 'joined' && !beta?.name ? null : status === 'joined' ? (
          <Setting name="Player name" about={<p className="meta">{beta?.name}</p>}>
            <ChangeName name={beta?.name ?? ''} />
          </Setting>
        ) : status === 'outdated' ? (
          <ReadChanges />
        ) : null}
        {status === 'joined' ? (
          <Setting name="Feedback" about={<p className="meta">Say what you think of EarthQuiz</p>}>
            <FeedbackButton />
          </Setting>
        ) : null}
      </section>

      <ProgressFile onImported={refresh} />

      <section className="results-card settings-card" aria-labelledby="settings-delete">
        <h2 id="settings-delete">Delete</h2>
        <ResetSkills onReset={refresh} />
        {status !== 'unasked' ? (
          <Setting
            name="Leave the beta test"
            about={
              <p className="meta">
                Deletes everything at once, on the server and on this device.{' '}
                <a
                  href="#/beta"
                  onClick={(event) => {
                    event.preventDefault();
                    policyLink('awards');
                    onNavigate({ name: 'beta' });
                  }}
                >
                  Data policy
                </a>
              </p>
            }
          >
            <LeaveBeta variant="small" />
          </Setting>
        ) : null}
      </section>
    </main>
  );
};
