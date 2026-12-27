// Silhouette's guesses at the outline on screen: six boxes, two across, the next one the field for a guess; the same
// guesses as a table for screen readers; and what the arrows mean.
import { ReactNode, RefObject } from 'react';
import { GuessFeedback, MAX_GUESSES } from '../engine/silhouette';
import { GeoUnitRecord } from '../types';

type Props = {
  slots: RefObject<HTMLOListElement | null>;
  feedback: GuessFeedback[];
  /** Guesses gone with an outline that was left unanswered: their boxes come first, empty. */
  lost: number;
  finished: boolean;
  /** The outline on screen is turned (the Rotated level). */
  turned: boolean;
  borders: (guess: GuessFeedback) => boolean;
  distance: (km: number) => string;
  name: (unit: GeoUnitRecord) => string;
  /** What stands in the next box: the field that opens the list of names. */
  field: ReactNode;
  /** A name is in it. */
  chosen: boolean;
  openList: () => void;
};

export const SilhouetteGuesses = ({ slots, feedback, lost, finished, turned, borders, distance, name, field, chosen, openList }: Props) => {
  const arrowsKey = `Arrows point from your guess towards the mystery place, as on a world map${turned ? ', however the outline is rotated' : ''}.`;
  const next = lost + feedback.length;
  return (
    <>
      {/* All six are there from the start, so the guesses left are on show and nothing below the outline ever moves. */}
      <ol className="clue-grid" ref={slots}>
        {Array.from({ length: MAX_GUESSES }, (_, i) => {
          const f = feedback[i - lost];
          if (!f) {
            // The next box is where the guess goes (WM, 24 Dec 2026): it is the field, and opens the list. A tap
            // on a box after it does the same, as they look as if they would. The list stands over all six
            // while it is open, and the outline above them keeps its place and its size (WM, 25 Dec 2026).
            if (!finished && i === next) {
              return (
                <li key={i} className={chosen ? 'clue-slot next chosen' : 'clue-slot next'}>
                  <span className="clue-number" aria-hidden="true">
                    {i + 1}
                  </span>
                  {field}
                </li>
              );
            }
            return (
              <li key={i} aria-hidden="true" className={i < lost ? 'clue-slot lost' : 'clue-slot'} onClick={i < lost || finished ? undefined : openList}>
                <span className="clue-number">{i + 1}</span>
              </li>
            );
          }
          return (
            <li key={i} aria-hidden="true" className={f.correct ? 'clue-slot filled correct' : 'clue-slot filled'}>
              <strong className="clue-name">{name(f.unit)}</strong>
              {f.correct ? (
                <span className="clue-mark">Correct ✓</span>
              ) : (
                <>
                  {borders(f) ? (
                    <span className="clue-distance borders">
                      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                        <path d="M2.5 1.5 8 1l3 3.5-1.5 5L4 11 1 7z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                      </svg>
                      borders
                    </span>
                  ) : (
                    <span className="clue-distance">{distance(f.distanceKm)}</span>
                  )}
                  <span className="arrow">{f.arrow}</span>
                </>
              )}
            </li>
          );
        })}
        {/* Only while there is one wrong guess: what the arrows mean, over the slots not yet reached. */}
        {!finished && feedback.length === 1 && !feedback[0].correct && !lost ? (
          // It lies over the boxes after the next one, so it opens the list as they do.
          <li key="key" aria-hidden="true" className="clue-key" onClick={openList}>
            {arrowsKey}
          </li>
        ) : null}
      </ol>
      {/* For screen readers. Wider than a phone it would be on show, with the key under it; the app never is now. */}
      {feedback.length ? (
        <div className="guess-table-box">
          <table className="guess-table">
            <caption className="sr-only">Your guesses so far</caption>
            <thead>
              <tr>
                <th scope="col">Guess</th>
                <th scope="col">Distance</th>
                <th scope="col">Direction</th>
                <th scope="col">Proximity</th>
              </tr>
            </thead>
            <tbody>
              {feedback.map((f) => (
                <tr key={f.unit.id} className={f.correct ? 'correct' : ''}>
                  <td>{name(f.unit)}</td>
                  <td>{f.correct ? '–' : f.borders ? 'borders' : distance(f.distanceKm)}</td>
                  <td>
                    <span aria-hidden="true" className="arrow">
                      {f.arrow}
                    </span>{' '}
                    <span className="direction">{f.correct ? 'found' : f.direction}</span>
                  </td>
                  <td>
                    <span className="proximity" style={{ ['--p' as string]: `${f.proximity}%` }}>
                      {f.proximity}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {feedback.some((f) => !f.correct) ? (
        <p className="meta guess-key" aria-hidden="true">
          {arrowsKey}
        </p>
      ) : null}
    </>
  );
};
