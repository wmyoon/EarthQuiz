// What EarthQuiz notices about how well it runs: how long things took to load, and problems it dealt with by itself.
// Said from anywhere (this file imports nothing that runs), and kept only as part of a tester's visit
// (beta/visitRecord.ts): for anyone else it goes nowhere.
import type { LoadName } from '../api/contract';

/** Each is a plain word, so nothing about the player or a place can be in one. A failed request adds which and how. */
export type Problem =
  | 'map' // the places' shapes and facts didn't load
  | 'globe-slow' // too slow to use: the flat map took over
  | 'globe-error'
  | 'globe-no-webgl'
  | 'globe-low-power'
  | 'save' // progress couldn't be saved on this device
  | 'round-dropped' // a kept round could no longer be played
  | 'daily-restarted' // the same, for a Daily: it began again
  | 'reload' // the page loaded itself again, for files an update had replaced
  | 'update-stuck' // an update didn't take over
  | 'upright' // a phone held sideways was asked to be turned
  | 'errors-more' // more errors than are sent from one page
  | 'records-lost' // records waiting to be sent were dropped, the oldest first
  | `api-${string}`;

type Listener = { problem: (what: Problem) => void; load: (what: LoadName, ms: number) => void };
let listener: Listener | null = null;

export const onNoticed = (next: Listener): void => {
  listener = next;
};
export const noteProblem = (what: Problem): void => listener?.problem(what);
export const noteLoad = (what: LoadName, ms: number): void => listener?.load(what, ms);
