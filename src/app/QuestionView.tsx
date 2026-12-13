// The question on screen in a Classic, Daily, Pinpoint or Review round: the prompt and hint, the outline,
// map or options, the answer form, and the answer dock with Next and the feedback.
import { ScoreChip } from '../ui/ScoreChip';
import { Dispatch, FormEvent, RefObject } from 'react';
import { OutlinePreview } from '../components/OutlinePreview';
import { dimensionLabel, HINT_PENALTY_POINTS, questionHint, questionPrompt } from '../engine/questions';
import type { RoundQuestion } from '../engine/picker';
import { BAND_GLYPH, ROUND_MAX, scoreBand } from '../engine/scoring';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { LocationSurface } from '../surfaces/LocationSurface';
import type { MapGame } from '../store/progress';
import type { PinMethod, SurfaceProps, SurfaceReveal } from '../surfaces/types';
import type { GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { NamePicker, PickerOption } from '../ui/NamePicker';
import type { RoundAction, RoundState } from './roundReducer';
import {
  answerFieldLabel,
  answerPlaceholder,
  bandClass,
  formatScore,
  parseGuess,
  ROUND_LENGTH_LABEL,
  scopeLabel,
} from './roundHelpers';

/** The elements App focuses and submits from outside (keyboard flow, a tap on the map). */
export type QuestionRefs = {
  form: RefObject<HTMLFormElement | null>;
  answerInput: RefObject<HTMLInputElement | null>;
  pickerButton: RefObject<HTMLButtonElement | null>;
  nextButton: RefObject<HTMLButtonElement | null>;
};

type Props = {
  scope: GeoScope;
  /** Which game this is: its own globe / flat map choice. */
  game: MapGame;
  units: GeoUnitRecord[];
  round: RoundState;
  dispatch: Dispatch<RoundAction>;
  question: RoundQuestion;
  /** The round's results so far, with the answer on screen once it's in. */
  liveRoundResults: QuestionResult[];
  /** Chinese Name: the options, in order. */
  choiceOptions: GeoUnitRecord[];
  /** Outline: every place, for the name picker. */
  pickerOptions: PickerOption[];
  contextGeometries: SurfaceProps['contextGeometries'];
  locationReveal: SurfaceReveal | null;
  pinDescription: string | undefined;
  refs: QuestionRefs;
  /** True for the second tap of a fast double tap that showed this question. */
  isGhostTap: () => boolean;
  onPin: SurfaceProps['onGuess'];
  onPinMethod: (method: PinMethod) => void;
  onSubmit: (event?: FormEvent) => void;
  onNext: () => void;
  /** Null in the Daily: its one go can't be thrown away, and the header's ← leaves it to finish later. */
  onQuit: (() => void) | null;
};

export const QuestionView = ({
  game,
  scope,
  units,
  round,
  dispatch,
  question,
  liveRoundResults,
  choiceOptions,
  pickerOptions,
  contextGeometries,
  locationReveal,
  pinDescription,
  refs,
  isGhostTap,
  onPin,
  onPinMethod,
  onSubmit,
  onNext,
  onQuit,
}: Props) => {
  const { textGuess, choiceGuessId, locationGuess, hintUsed, submitted: submittedResult, inputError, confirmQuit, results } = round;
  const { form: formRef, answerInput: answerInputRef, pickerButton: pickerButtonRef, nextButton: nextButtonRef } = refs;
  const currentDimension = question.dimension;
  const activeUnit = question.unit;
  const questionIndex = round.index;
  const roundQuestions = round.questions;
  const { isNumeric: isNumericQuestion, parsedRaw, parsedPreview } = parseGuess(currentDimension, textGuess);
  const chineseNameDisplay =
    currentDimension === 'chineseName' && activeUnit.nameLocal ? shortChineseName(activeUnit.nameLocal) : '';
  const usesTextInput =
    currentDimension === 'outline' || currentDimension === 'capital' || currentDimension === 'population' || currentDimension === 'area';
  const showTargetOutline = currentDimension === 'capital' || currentDimension === 'population' || currentDimension === 'area';
  const boxFirst = currentDimension === 'area' || currentDimension === 'population';
  const targetOutline = showTargetOutline ? (
    <OutlinePreview geometry={activeUnit.outlineGeometry ?? activeUnit.geometry} label={`Outline of ${activeUnit.name}`} compact />
  ) : null;

  return (
    <>
      <div className="quiz-head">
        <h2>{dimensionLabel(currentDimension)}</h2>
        <ol className="progress-pill" aria-label={`Question ${questionIndex + 1} of ${roundQuestions.length}`}>
          {roundQuestions.map((question, index) => {
            const result = liveRoundResults[index];
            const band = result ? scoreBand(result.finalScore) : null;
            const cls = band ? `dot done ${band}` : index === questionIndex ? 'dot current' : 'dot';
            return (
              <li
                key={`${question.dimension}-${question.unit.id}-${index}`}
                className={cls}
                aria-label={result ? `${dimensionLabel(question.dimension)}: ${formatScore(result.finalScore)}` : dimensionLabel(question.dimension)}
              >
                {band ? <span aria-hidden="true">{BAND_GLYPH[band]}</span> : null}
              </li>
            );
          })}
        </ol>
      </div>

      {/* The hint sits small beside the question, not in the answer dock, so the map gets the room
          (WM, 7 Dec 2026). It keeps its place once the answer is in, so the question never rewraps. */}
      <div className="prompt-row">
        <p className="prompt">
          {question.askedAs && currentDimension === 'location' ? (
            <>
              Put your pin on{' '}
              <span lang="zh-Hans" className="cjk prompt-chinese">
                {question.askedAs}
              </span>
            </>
          ) : (
            questionPrompt(currentDimension, activeUnit, scope)
          )}
        </p>
        <button
          type="button"
          className="hint-button"
          onClick={() => dispatch({ type: 'hint' })}
          disabled={hintUsed}
          style={submittedResult ? { visibility: 'hidden' } : undefined}
        >
          {/* Both labels share one cell, the unused one hidden, so the button keeps its width. */}
          <span className="hint-label" style={hintUsed ? { visibility: 'hidden' } : undefined}>
            Hint −{formatScore(HINT_PENALTY_POINTS)}
          </span>
          <span className="hint-label" style={hintUsed ? undefined : { visibility: 'hidden' }}>
            Hint shown
          </span>
        </button>
      </div>

      {currentDimension === 'outline' ? (
        <OutlinePreview geometry={activeUnit.outlineGeometry ?? activeUnit.geometry} label={`Outline of the mystery ${ROUND_LENGTH_LABEL[scope]}`} />
      ) : null}

      {/* Area and Population put their answer box first and the outline under it (WM, 9 and 10 Dec 2026). */}
      {showTargetOutline && !boxFirst ? targetOutline : null}

      {currentDimension === 'chineseName' ? (
        <section className="local-name-card" aria-label="Chinese name">
          <p className="local-name-text" lang="zh-Hans">
            {chineseNameDisplay || 'N/A'}
          </p>
        </section>
      ) : null}

      {currentDimension === 'location' ? (
        <LocationSurface
          game={game}
          scope={scope}
          units={units}
          contextGeometries={contextGeometries}
          guess={locationGuess}
          onGuess={onPin}
          reveal={locationReveal}
          ariaLabel={`Map of ${scopeLabel(scope)}.`}
          helpText={
            submittedResult
              ? undefined
              : locationGuess
                ? 'Pin placed: press Enter to send it, or move it with the arrow keys.'
                : 'Tap the place to answer: your tap is your answer. Pinch, Ctrl+scroll or +/− to zoom; drag to pan.'
          }
          onSubmitRequest={() => formRef.current?.requestSubmit()}
          pinDescription={pinDescription}
          onPinMethod={onPinMethod}
        />
      ) : null}

      <form ref={formRef} className="answer-form" onSubmit={onSubmit} noValidate>
        {currentDimension === 'outline' ? (
          <NamePicker
            fieldLabel={answerFieldLabel(currentDimension, scope)}
            title={scope === 'world' ? 'Which country or territory?' : 'Which division?'}
            options={pickerOptions}
            value={textGuess}
            disabled={Boolean(submittedResult)}
            buttonRef={pickerButtonRef}
            describedBy={inputError ? 'answer-error' : undefined}
            invalid={Boolean(inputError)}
            onPick={(name) => {
              dispatch({ type: 'text', value: name });
            }}
          />
        ) : usesTextInput ? (
          <label className="field">
            <span>{answerFieldLabel(currentDimension, scope)}</span>
            <input
              ref={answerInputRef}
              type="text"
              inputMode={isNumericQuestion ? 'decimal' : 'text'}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize={isNumericQuestion ? 'none' : 'words'}
              spellCheck={false}
              enterKeyHint="go"
              value={textGuess}
              placeholder={answerPlaceholder(currentDimension)}
              onChange={(event) => {
                dispatch({ type: 'text', value: event.target.value });
              }}
              disabled={Boolean(submittedResult)}
              aria-invalid={Boolean(inputError)}
              aria-describedby={inputError ? 'answer-error' : isNumericQuestion ? 'parsed-preview' : undefined}
            />
            {/* Kept (hidden) after Submit, so the panel above doesn't jump up when the answer appears. */}
            {isNumericQuestion ? (
              <small
                id="parsed-preview"
                className="parsed-preview"
                aria-live="polite"
                aria-hidden={submittedResult ? true : undefined}
                style={submittedResult ? { visibility: 'hidden' } : undefined}
              >
                {parsedPreview !== null
                  ? `= ${formatNumber(parsedPreview)}${currentDimension === 'area' ? ' km²' : ' people'}`
                  : parsedRaw !== null
                    ? 'Must be more than 0.'
                    : textGuess.trim()
                      ? 'Not a number yet. Try 45m, 1.2 million or 650000.'
                      : 'Use k, m or b (or bn, mn) for thousand, million, billion.'}
              </small>
            ) : null}
          </label>
        ) : null}

        {boxFirst ? targetOutline : null}

        {currentDimension === 'chineseName' ? (
          <fieldset className="dimension-picker" tabIndex={-1}>
            <legend>Choose one (keys 1–{choiceOptions.length})</legend>
            <div className="option-grid">
              {choiceOptions.map((option, index) => {
                const isAnswer = submittedResult && option.id === activeUnit.id;
                const isWrongPick = submittedResult && option.id === choiceGuessId && option.id !== activeUnit.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={[
                      'option-button',
                      choiceGuessId === option.id ? 'selected' : '',
                      isAnswer ? 'correct' : '',
                      isWrongPick ? 'wrong' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => {
                      if (!submittedResult && !isGhostTap()) {
                        dispatch({ type: 'choose', id: option.id });
                      }
                    }}
                    onKeyDown={(event) => {
                      // Enter on the already-chosen option submits instead of re-picking it.
                      if (event.key === 'Enter' && choiceGuessId === option.id) {
                        event.preventDefault();
                        formRef.current?.requestSubmit();
                      }
                    }}
                    disabled={Boolean(submittedResult)}
                    aria-pressed={choiceGuessId === option.id}
                  >
                    <span className="option-key" aria-hidden="true">
                      {index + 1}
                    </span>
                    {shortEnglishName(option.name)}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {inputError ? (
          <p id="answer-error" className="error-text" role="alert">
            {inputError}
          </p>
        ) : null}

        {hintUsed && !submittedResult ? (
          <p className="hint" role="status">
            Hint: {questionHint(currentDimension, activeUnit)}
          </p>
        ) : null}

      {/* The answer dock: the next action and the feedback stay pinned to the bottom of a phone screen,
          so Next never needs scrolling (Phase 3d, WM #1/#3). */}
      <div className={!submittedResult && currentDimension === 'location' ? 'answer-dock empty' : 'answer-dock'}>
        {/* Next comes first, above the feedback: at the foot of an iPhone screen Safari's toolbar
            can cover the bottom of the dock, and Next must never need scrolling (WM, 6 Dec 2026). */}
        {/* A map question has no Submit here: a tap answers, or Drop pin turns into Submit. */}
        {!submittedResult && currentDimension === 'location' ? null : (
        <div className="actions-row">
          {!submittedResult ? (
            <button key="submit" type="submit" className="button primary">
              Submit
            </button>
          ) : (
            <button
              key="next"
              ref={nextButtonRef}
              type="button"
              className="button primary"
              onClick={onNext}
              onKeyDown={(event) => {
                // A held-down Enter from the submit keypress auto-repeats; ignore repeats.
                if (event.repeat) {
                  event.preventDefault();
                }
              }}
            >
              {questionIndex === roundQuestions.length - 1 ? 'See results' : 'Next question →'}
            </button>
          )}
        </div>
        )}
      <div aria-live="polite" className="feedback-slot">
        {submittedResult ? (
          <section className={`feedback ${bandClass(submittedResult.finalScore)}`}>
            <div className="feedback-row">
              <ScoreChip score={submittedResult.finalScore} />
              <p>
                <strong>{submittedResult.feedback}</strong>
              </p>
            </div>
            {submittedResult.rawScore === ROUND_MAX && submittedResult.dimension !== 'population' && submittedResult.dimension !== 'area' ? (
              <p className="feedback-correct">✓ {submittedResult.answerLabel}</p>
            ) : (
              <dl className="feedback-answers">
                <div>
                  <dt>You said</dt>
                  <dd>{submittedResult.guessLabel}</dd>
                </div>
                <div>
                  <dt>Answer</dt>
                  <dd>{submittedResult.answerLabel}</dd>
                </div>
              </dl>
            )}
            <details className="feedback-more">
              <summary>About this answer</summary>
            {submittedResult.detail ? <p className="feedback-detail">{submittedResult.detail}</p> : null}
            <p className="feedback-facts">
              {shortEnglishName(activeUnit.name)}
              {activeUnit.nameLocal && activeUnit.nameLocal !== activeUnit.name ? ` (${activeUnit.nameLocal})` : ''} · capital{' '}
              {activeUnit.capitalPrimary} · {formatNumber(activeUnit.population.value)} people ({activeUnit.population.refDate}) ·{' '}
              {formatNumber(activeUnit.areaKm2.value)} km²
            </p>
            </details>
            {submittedResult.hintUsed ? (
              <p className="penalty-note">Hint used: −{formatScore(HINT_PENALTY_POINTS)} points.</p>
            ) : null}
          </section>
        ) : null}
      </div>

      </div>
      </form>

      {!onQuit ? null : confirmQuit ? (
        <p className="quit-confirm">
          Quit and lose this round’s answers?{' '}
          <button type="button" className="mini-button" onClick={onQuit}>
            Yes, quit
          </button>{' '}
          <button type="button" className="mini-button" onClick={() => dispatch({ type: 'confirmQuit', value: false })}>
            Keep playing
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="mini-button"
          onClick={() => (results.length > 0 || submittedResult ? dispatch({ type: 'confirmQuit', value: true }) : onQuit())}
        >
          Quit round
        </button>
      )}
    </>
  );
};
