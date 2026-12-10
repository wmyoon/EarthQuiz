// The side panel on the App screen: strongest and weakest question types, an average per type, and (in a
// sheet) reset, export and import of progress, and notes on the data.
import { ChangeEvent, Dispatch, SetStateAction } from 'react';
import { dimensionLabel } from '../engine/questions';
import { ROUND_MAX } from '../engine/scoring';
import { clearProgress, exportFileName, exportProgress, importProgress, loadProgress } from '../store/progress';
import { checkMembership } from '../beta/membership';
import type { GeoRegistryBundle, GeoScope, ProgressState, QuizDimension } from '../types';
import { SheetButton } from '../ui/Sheet';
import { bandClass, formatScore, MIN_ATTEMPTS_FOR_STRONGEST, scopeLabel } from './roundHelpers';

type Props = {
  scope: GeoScope;
  registry: GeoRegistryBundle;
  progress: ProgressState;
  /** This scope's question types, in round order. */
  dimensions: QuizDimension[];
  /** No reset during a round. */
  inRound: boolean;
  // Kept by App, so they outlast the panel (it's hidden on some intros).
  confirmReset: boolean;
  setConfirmReset: (value: boolean) => void;
  fileMessage: string;
  setFileMessage: (value: string) => void;
  setProgressByScope: Dispatch<SetStateAction<Record<GeoScope, ProgressState>>>;
};

export const ProgressPanel = ({
  scope,
  registry,
  progress,
  dimensions,
  inRound,
  confirmReset,
  setConfirmReset,
  fileMessage,
  setFileMessage,
  setProgressByScope,
}: Props) => {
  const dimensionAverages = dimensions.map((dimension) => {
    const stats = progress.dimensions[dimension];
    return {
      dimension,
      average: stats.attempts ? stats.totalScore / stats.attempts : null,
      attempts: stats.attempts,
    };
  });

  const ranked = dimensionAverages
    .filter((item): item is { dimension: QuizDimension; average: number; attempts: number } => item.average !== null && item.attempts >= MIN_ATTEMPTS_FOR_STRONGEST)
    .sort((a, b) => b.average - a.average);
  const strongest = ranked.length >= 2 ? ranked[0] : null;
  const weakest = ranked.length >= 2 ? ranked[ranked.length - 1] : null;

  // Progress stays on the device; a file is the only way to move it to another one.
  const downloadProgress = (): void => {
    const url = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFileMessage('Progress exported.');
  };

  const uploadProgress = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    file.text().then((text) => {
      const result = importProgress(text);
      if (result.ok) {
        setProgressByScope(result.store.scopes);
        setFileMessage('Progress imported.');
        // Beta: an old backup may hold a device key the server no longer knows; it is dropped then.
        void checkMembership();
      } else {
        setFileMessage(result.error);
      }
    });
  };

  return (
    <aside className="card side-card" aria-label="Your progress">
      <h3>Your progress</h3>
      <p>
        {progress.roundsPlayed === 0
          ? 'Finish a round to start tracking your strengths.'
          : strongest && weakest
            ? `Strongest: ${dimensionLabel(strongest.dimension)} (${formatScore(strongest.average)}). Work on: ${dimensionLabel(weakest.dimension)} (${formatScore(weakest.average)}).`
            : `Play a few more rounds to see your strongest and weakest skills.`}
      </p>

      {/* One sideways row of question types (Phase 4), not a column. */}
      <ul className="dimension-list dimension-strip">
        {dimensionAverages.map((item) => (
          <li key={item.dimension}>
            <div>
              <strong>{dimensionLabel(item.dimension)}</strong>
              <span>
                {item.attempts} {item.attempts === 1 ? 'attempt' : 'attempts'}
              </span>
            </div>
            <div className="dimension-score">
              {item.average === null ? '–' : formatScore(item.average)}
              <span className="meter" aria-hidden="true">
                <span style={{ width: `${((item.average ?? 0) / ROUND_MAX) * 100}%` }} className={item.average === null ? '' : bandClass(item.average)} />
              </span>
            </div>
          </li>
        ))}
      </ul>

      <SheetButton label="Progress and data" title="Your progress and the data" help="progress">
        {progress.roundsPlayed > 0 && !inRound ? (
          confirmReset ? (
            <div className="actions-row">
              <button
                type="button"
                className="button secondary danger"
                onClick={() => {
                  clearProgress(scope);
                  setProgressByScope((previous) => ({ ...previous, [scope]: loadProgress(scope) }));
                  setConfirmReset(false);
                }}
              >
                Yes, reset
              </button>
              <button type="button" className="button secondary" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="text-button" onClick={() => setConfirmReset(true)}>
              Reset {scopeLabel(scope)} progress
            </button>
          )
        ) : null}

        <div className="actions-row progress-file">
          <button type="button" className="text-button" onClick={downloadProgress}>
            Export progress
          </button>
          <label className="text-button">
            Import progress
            <input type="file" accept="application/json,.json" className="sr-only" onChange={uploadProgress} />
          </label>
        </div>
        {fileMessage ? (
          <p className="file-message" role="status">
            {fileMessage}
          </p>
        ) : null}
        <h3>About the data</h3>
        <p>{registry.dataNote}</p>
        <p>
          Boundaries: {registry.boundaryModel.replace(/\.+$/, '')}. {registry.units.length} units loaded. Map shapes are simplified for
          fast loading.
        </p>
      </SheetButton>
    </aside>
  );
};
