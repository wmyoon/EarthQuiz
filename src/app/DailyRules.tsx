// How to play the Daily (WM, 11 Dec 2026: a new player was dropped into a format they didn't know). In the manner
// of NYT Games' How To Play: three short steps, drawn rather than explained. In the window before someone's first
// Daily (DailyIntro), and behind the ? in the Daily's header ever after.
import { DAILY_MAX_SECONDS, QUESTION_MAX_SECONDS } from '../api/contract';
import { BAND_GLYPH, BAND_LABEL, type ScoreBand } from '../engine/scoring';
import type { GeoScope } from '../types';
import { MetricIcon } from '../ui/MetricIcon';
import './daily-rules.css';

/** Italy, from the app's own map data. */
const ITALY =
  'M6.6 6.9L9.2 6.9L11.0 4.7L12.8 7.3L13.7 4.5L16.2 5.6L16.1 4.3L17.4 4.3L17.4 2.9L19.1 3.3L19.7 2.5L22.8 2.0L23.5 3.7L27.6 4.4L26.5 5.4L27.4 5.8L26.8 6.6L28.0 8.3L27.2 7.5L25.8 7.5L22.7 9.5L23.9 10.9L23.1 11.5L23.4 14.0L27.3 16.9L28.8 20.9L30.8 23.1L35.2 23.8L34.6 25.6L39.1 28.1L42.2 30.5L42.3 32.7L41.3 32.3L40.6 30.7L37.8 29.8L36.3 32.8L38.4 34.4L38.5 36.3L36.6 37.0L36.6 38.5L35.0 40.6L33.9 40.6L34.3 37.6L35.5 36.5L33.6 31.6L32.5 31.8L31.4 30.9L31.0 29.1L29.6 29.5L30.0 28.8L28.7 28.6L27.6 26.6L25.5 26.7L21.2 22.3L19.4 21.8L19.6 21.1L17.5 19.5L16.3 14.9L12.1 13.2L9.9 15.5L8.1 15.9L8.6 14.3L6.5 14.0L6.6 11.5L5.3 10.4L6.9 9.7L5.9 7.5ZM15.3 29.5L14.5 35.7L12.9 35.0L12.9 36.1L11.7 36.7L10.9 35.2L11.5 33.1L11.0 32.3L10.3 27.8L11.3 28.4L13.6 26.6L14.9 27.7L14.4 28.0ZM33.3 39.0L31.9 42.5L32.7 44.5L31.9 46.0L24.1 41.9L23.6 41.1L24.5 39.5L25.1 40.2L26.4 39.4L27.9 40.4Z';
/** Heilongjiang, from the app's own map data: China's example, in Italy's place (WM, 16 Dec 2026). */
const HEILONGJIANG =
  'M24.7 41.7L24.1 42.1L24.1 43.2L23.1 43.2L22.4 41.1L21.2 41.0L21.3 39.5L20.8 38.7L19.8 38.1L18.3 38.7L17.5 38.1L17.1 37.0L15.5 37.5L14.9 36.9L14.4 37.4L13.2 37.3L12.2 36.1L12.0 33.8L9.6 33.8L9.2 33.0L9.5 32.2L10.8 32.3L11.1 31.0L10.6 31.4L10.2 30.6L10.2 31.3L9.0 31.6L8.6 30.3L7.5 29.2L7.9 28.3L9.7 27.1L12.6 24.1L13.0 24.1L13.4 25.9L13.7 25.7L14.4 21.7L14.8 21.1L15.7 21.1L16.0 20.4L15.7 17.7L18.3 13.2L16.4 10.6L15.7 10.3L14.1 11.8L11.4 11.5L10.1 12.1L9.2 11.7L8.3 8.3L8.7 7.6L6.9 6.5L5.7 7.4L4.1 6.1L5.8 4.0L4.8 3.0L7.2 2.3L10.7 2.0L14.7 4.0L15.5 3.6L16.9 4.1L17.3 4.5L17.0 5.1L18.3 5.5L17.9 6.1L19.3 7.5L18.9 7.9L19.7 8.2L19.4 9.0L20.7 11.5L20.4 12.0L20.9 11.7L20.7 12.9L21.8 14.3L21.9 16.1L22.8 16.5L22.5 18.3L23.5 19.4L26.1 19.3L26.1 19.8L27.2 20.4L28.3 20.1L30.5 22.5L31.8 22.5L31.3 23.6L32.3 24.9L31.7 25.8L32.8 27.6L37.3 27.5L37.6 26.5L38.8 25.8L40.0 26.0L41.7 24.8L43.9 24.6L43.2 26.3L43.9 27.5L43.3 28.5L42.1 29.2L42.3 30.1L41.1 32.9L41.3 33.8L40.0 35.7L40.0 36.6L39.0 37.5L39.0 38.8L38.5 39.3L35.4 37.9L34.2 39.5L32.6 40.0L33.7 43.5L33.3 46.0L32.4 46.0L31.0 45.1L31.0 43.4L30.1 44.3L29.5 43.6L27.5 44.6L27.6 45.3L26.5 45.5L25.1 42.5L25.4 41.6Z';
const STAR = 'M24 11l3.9 8.3 9.1 1.2-6.7 6.3 1.7 9L24 31.4l-8 4.4 1.7-9-6.7-6.3 9.1-1.2z';
const PIN = 'M24 4a14 14 0 0 1 14 14c0 10-14 26-14 26S10 28 10 18A14 14 0 0 1 24 4z';

/** A picture of each kind of question, under the name it has in the game. */
const KINDS = [
  ['Outline', 'outline'],
  ['Location', <g key="p"><path className="how-accent" d={PIN} /><circle className="how-hole" cx="24" cy="18" r="5" /></g>],
  ['Capital', <g key="p"><circle className="how-ring" cx="24" cy="24" r="20" /><path className="how-ink" d={STAR} /></g>],
  ['Population', 'population'],
  ['Area', 'area'],
] as const;

const BANDS: Array<[ScoreBand, string]> = [
  ['great', '4,000 to 5,000'],
  ['good', '2,000 or more'],
  ['close', '500 or more'],
  ['miss', 'under 500'],
];

const MINUTES = ['no', 'one', 'two', 'three', 'four', 'five', 'six'][DAILY_MAX_SECONDS / 60] ?? String(DAILY_MAX_SECONDS / 60);

/** The kinds of question, each as a picture under its name (the Daily's first step, and Classic's). */
export const Kinds = ({ scope }: { scope: GeoScope }) => (
  <ul className="how-kinds">
    {KINDS.map(([name, picture]) => (
      <li key={name}>
        {picture === 'outline' ? (
          <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <path className="how-ink" d={scope === 'china' ? HEILONGJIANG : ITALY} />
          </svg>
        ) : picture === 'population' || picture === 'area' ? (
          <MetricIcon metric={picture} />
        ) : (
          <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            {picture}
          </svg>
        )}
        {name}
      </li>
    ))}
    {scope === 'china' ? (
      <li>
        <span className="how-cjk" lang="zh-Hans" aria-hidden="true">
          中
        </span>
        Chinese name
      </li>
    ) : null}
  </ul>
);

export const DailyRules = ({ scope }: { scope: GeoScope }) => (
  <ol className="how-steps">
    <li>
      <h2>{scope === 'world' ? 'Answer one question of each type' : 'Answer five questions, from these six types'}</h2>
      <Kinds scope={scope} />
    </li>
    <li>
      <h2>The closer you get, the more you score</h2>
      <div className="how-score">
        {/* A target: your pin, some way from the answer in the middle. */}
        <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <circle className="how-miss" cx="50" cy="50" r="49" />
          <circle className="how-close" cx="50" cy="50" r="38" />
          <circle className="how-good" cx="50" cy="50" r="26" />
          <circle className="how-great" cx="50" cy="50" r="13" />
          <path className="how-gap" d="M50 50L68 36" />
          <circle className="how-dot" cx="50" cy="50" r="3" />
          <path className="how-pin" transform="translate(56 10) scale(0.5 0.6)" d={PIN} />
        </svg>
        <ul>
          {BANDS.map(([band, points]) => (
            <li key={band}>
              <span className={`score-chip ${band}`} aria-hidden="true">
                {BAND_GLYPH[band]}
              </span>{' '}
              <strong>{BAND_LABEL[band]}</strong> {points}
            </li>
          ))}
        </ul>
      </div>
    </li>
    <li>
      <h2>Finish in {MINUTES} minutes</h2>
      <p>
        Any longer, or over {QUESTION_MAX_SECONDS} seconds on one question, and it won’t count in your leagues. A clock shows the time left.
      </p>
    </li>
  </ol>
);
