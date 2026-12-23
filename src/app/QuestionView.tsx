// The question on screen in a Classic, Daily, Pinpoint or Review round: the prompt and hint, the outline,
// map or options, the answer form, and the answer dock: a typed answer's box (with the unit buttons for a
// number), the feedback, and at the foot the one place for the button that moves the round on: Skip and Submit
// (or the map's Drop pin), then Next question or See results (board A3; WM, 23 Dec 2026).
import { AwayNote } from '../ui/AwayNote';
import { ScoreChip } from '../ui/ScoreChip';
import { Dispatch, FormEvent, ReactNode, RefObject, useEffect, useState } from 'react';
import { PlaceOutline } from '../components/OutlinePreview';
import { dimensionLabel, HINT_PENALTY_POINTS, questionHint, questionPrompt } from '../engine/questions';
import type { RoundQuestion } from '../engine/picker';
import { ROUND_MAX } from '../engine/scoring';
import { areaText, inMeasure } from '../lib/measure';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { LocationSurface } from '../surfaces/LocationSurface';
import type { MapGame } from '../store/progress';
import type { PinMethod, SurfaceProps, SurfaceReveal } from '../surfaces/types';
import type { GeoScope, GeoUnitRecord } from '../types';
import { useMeasure } from '../ui/measure';
import { NamePicker, PickerOption } from '../ui/NamePicker';
import { guessText } from './roundReducer';
import type { NumberUnit, RoundAction, RoundState } from './roundReducer';
import {
  answerFieldLabel,
  bandClass,
  formatScore,
  isPicked,
  parseGuess,
  ROUND_LENGTH_LABEL,
  scopeLabel,
} from './roundHelpers';
import { prefetchOutlines } from './useOutlines';

/** The unit buttons beside a number answer: a tap saves typing the zeros (the number keypad has no letters). */
const UNITS: { unit: NumberUnit; label: string }[] = [
  { unit: 'k', label: 'thousand' },
  { unit: 'm', label: 'million' },
  { unit: 'b', label: 'billion' },
];

/** The elements App focuses and submits from outside (keyboard flow, the map's own Submit). */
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
  /** Why this question is here, if one left unanswered was replaced by it (or it was skipped). */
  note?: string | null;
  /** The Daily's clock, beside the question, over Hint. */
  clock?: ReactNode;
  /** A first Daily, question 1: the rule in a line, over the question (it was a window before the Daily). */
  rule?: ReactNode;
  /** The question can be answered: an outline to name is drawn, or the globe or map has arrived. */
  onReady?: () => void;
  /** Chinese name: the options, in order. */
  choiceOptions: GeoUnitRecord[];
  /** What an answer is picked from: every place for an outline, every city for a capital. */
  pickerOptions: PickerOption[];
  cityOptions: PickerOption[];
  contextGeometries: SurfaceProps['contextGeometries'];
  locationReveal: SurfaceReveal | null;
  pinDescription: string | undefined;
  refs: QuestionRefs;
  /** True for the second tap of a fast double tap that showed this question. */
  isGhostTap: () => boolean;
  onPin: SurfaceProps['onGuess'];
  onPinMethod: (method: PinMethod) => void;
  onSubmit: (event?: FormEvent) => void;
  onSkip: () => void;
  onNext: () => void;
};

export const QuestionView = ({
  game,
  scope,
  units,
  round,
  dispatch,
  question,
  note,
  clock,
  rule,
  onReady,
  choiceOptions,
  pickerOptions,
  cityOptions,
  contextGeometries,
  locationReveal,
  pinDescription,
  refs,
  isGhostTap,
  onPin,
  onPinMethod,
  onSubmit,
  onSkip,
  onNext,
}: Props) => {
  const { textGuess, unitGuess, choiceGuessId, locationGuess, hintUsed, submitted: submittedResult, inputError } = round;
  const { form: formRef, answerInput: answerInputRef, pickerButton: pickerButtonRef, nextButton: nextButtonRef } = refs;
  const currentDimension = question.dimension;
  const activeUnit = question.unit;
  const questionIndex = round.index;
  const roundQuestions = round.questions;
  const measure = useMeasure();
  /** A question, an answer or its feedback, all made in kilometres, in the player's units. */
  const read = (text: string): string => inMeasure(text, measure);
  const { isNumeric: isNumericQuestion, parsedRaw, parsedPreview } = parseGuess(currentDimension, guessText(round), measure);
  const chineseNameDisplay =
    currentDimension === 'chineseName' && activeUnit.nameLocal ? shortChineseName(activeUnit.nameLocal) : '';
  const picked = isPicked(currentDimension);
  const isCapital = currentDimension === 'capital';
  // The whole round's outlines at once, so that none of them is waited for.
  useEffect(
    () => prefetchOutlines(scope, roundQuestions.filter((q) => q.dimension !== 'location' && q.dimension !== 'chineseName').map((q) => q.unit.id)),
    [scope, roundQuestions],
  );
  const hint = hintUsed && !submittedResult ? questionHint(currentDimension, activeUnit, measure) : undefined;
  const hintLine = hint ? (
    <p className="hint" role="status">
      Hint: {hint}
    </p>
  ) : null;
  const pressedUnit = UNITS.find((item) => item.unit === unitGuess);
  // Where a map question's own buttons go (Skip, and Drop pin or Submit): the foot, where every other question has
  // its Submit. State, not a ref, so the map draws them once the place exists.
  const [mapActions, setMapActions] = useState<HTMLElement | null>(null);
  const isMap = currentDimension === 'location';
  // What the place is, shown with the answer (it was folded under "About this answer"). The name is in the question
  // or the answer already; the name in its own writing leads where there is one.
  const fact = [
    activeUnit.nameLocal && activeUnit.nameLocal !== activeUnit.name ? activeUnit.nameLocal : '',
    `capital ${activeUnit.capitalPrimary}`,
    `${formatNumber(activeUnit.population.value)} people (${activeUnit.population.refDate})`,
    areaText(activeUnit.areaKm2.value, measure),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      {/* The kind of question is in the question's own words; its name stays for screen readers. */}
      <h2 className="sr-only">{dimensionLabel(currentDimension)}</h2>
      {rule ? <p className="first-rule">{rule}</p> : null}

      {/* The hint sits small beside the question, not in the answer dock, so the map gets the room
          (WM, 7 Dec 2026). It keeps its place once the answer is in, so the question never rewraps. */}
      <div className="prompt-row">
        <p className="prompt">
          {question.askedAs && currentDimension === 'location' ? (
            <>
              Drop your pin on{' '}
              <span lang="zh-Hans" className="cjk prompt-chinese">
                {question.askedAs}
              </span>
            </>
          ) : (
            read(questionPrompt(currentDimension, activeUnit, scope))
          )}
        </p>
        {/* The Daily's clock, while it has one, is over Hint: in the bar it would not fit the narrowest phone once
            it says "Question 0:42", and a line of its own took the room of one. */}
        <div className="prompt-side">
          {/* Its room is kept from the start: the clock is drawn a moment after the question. */}
          {clock ? <span className="clock-slot">{clock}</span> : null}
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
      </div>

      <AwayNote>{note}</AwayNote>

      {currentDimension === 'outline' ? (
        <PlaceOutline scope={scope} unit={activeUnit} label={`Outline of the mystery ${ROUND_LENGTH_LABEL[scope]}`} onShown={onReady} />
      ) : null}

      {isNumericQuestion || isCapital ? (
        <PlaceOutline scope={scope} unit={activeUnit} label={`Outline of ${activeUnit.name}`} compact={isNumericQuestion} />
      ) : null}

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
          // The map's Submit can sit where Next was: the second tap of a double tap is not a Submit.
          onSubmitRequest={() => {
            if (!isGhostTap()) formRef.current?.requestSubmit();
          }}
          ignoreTap={isGhostTap}
          onSkip={onSkip}
          pinDescription={pinDescription}
          onPinMethod={onPinMethod}
          onReady={onReady}
          actionsHost={mapActions}
        />
      ) : null}

      <form ref={formRef} className="answer-form" onSubmit={onSubmit} noValidate>
        {/* Once the answer is in, the feedback's "You said" takes the field's place, as it does a typed answer's. */}
        {picked ? hintLine : null}
        {picked && !submittedResult ? (
          <NamePicker
            key={`${questionIndex}:${activeUnit.id}`}
            fieldLabel={answerFieldLabel(currentDimension, scope)}
            title={isCapital ? 'Which city is the capital?' : scope === 'world' ? 'Which country or territory?' : 'Which division?'}
            what={isCapital ? 'cities' : 'places'}
            recap={isCapital ? `Capital of ${shortEnglishName(activeUnit.name)}` : <PlaceOutline scope={scope} unit={activeUnit} label="" compact />}
            hint={hint}
            options={isCapital ? cityOptions : pickerOptions}
            value={textGuess}
            buttonRef={pickerButtonRef}
            describedBy={inputError ? 'answer-error' : undefined}
            invalid={Boolean(inputError)}
            onPick={(name) => {
              dispatch({ type: 'text', value: name });
            }}
          />
        ) : null}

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

        {picked ? null : hintLine}

      {/* The answer dock: the feedback and the next action stay pinned to the bottom of a phone screen,
          so Next never needs scrolling (Phase 3d, WM #1/#3). */}
      <div className="answer-dock">
        {/* A typed answer's box (Population, Area) is in the dock too, with Submit under it: the dock rises with the
            on-screen keyboard, so the keyboard never covers what is being typed (WM, 15 Dec 2026). Once the answer
            is in, the feedback's "You said" takes its place. */}
        {isNumericQuestion && !submittedResult ? (
          <div className="answer-entry">
            <div className="answer-entry-row">
              <label className="field">
                <span className="sr-only">{read(answerFieldLabel(currentDimension, scope))}</span>
                <input
                  ref={answerInputRef}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="go"
                  value={textGuess}
                  placeholder="Your estimate"
                  onChange={(event) => {
                    dispatch({ type: 'text', value: event.target.value });
                  }}
                  aria-invalid={Boolean(inputError)}
                  aria-describedby={inputError ? 'answer-error' : 'parsed-preview'}
                />
              </label>
              <div className="seg unit-buttons" role="group" aria-label="Unit">
                {UNITS.map(({ unit, label }) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={unitGuess === unit}
                    // The box keeps the keyboard: a unit is picked without closing it.
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => dispatch({ type: 'unit', value: unit })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {inputError ? (
              <p id="answer-error" className="error-text" role="alert">
                {inputError}
              </p>
            ) : (
              <small id="parsed-preview" className="parsed-preview" aria-live="polite">
                {parsedPreview !== null
                  ? `= ${currentDimension === 'area' ? areaText(parsedPreview, measure) : `${formatNumber(parsedPreview)} people`}`
                  : parsedRaw !== null
                    ? 'Must be more than 0.'
                    : textGuess.trim()
                      ? 'Not a number yet. Try 1.2 or 650000.'
                      : pressedUnit
                        ? `How many ${pressedUnit.label}?`
                        : 'Tap a unit to save typing the zeros.'}
              </small>
            )}
          </div>
        ) : null}
        {/* What is missing ("Tap the map to drop your pin first."), over the button. A number's is under its box. */}
        {inputError && !isNumericQuestion ? (
          <p id="answer-error" className="error-text" role="alert">
            {inputError}
          </p>
        ) : null}

      <div aria-live="polite" className="feedback-slot">
        {submittedResult ? (
          <section className={`feedback ${bandClass(submittedResult.finalScore)}`}>
            <div className="feedback-row">
              <ScoreChip score={submittedResult.finalScore} of={ROUND_MAX} />
              <p>
                <strong>{read(submittedResult.feedback)}</strong>
              </p>
            </div>
            {submittedResult.rawScore === ROUND_MAX && submittedResult.dimension !== 'population' && submittedResult.dimension !== 'area' ? (
              <p className="feedback-correct">✓ {submittedResult.answerLabel}</p>
            ) : (
              <dl className="feedback-answers">
                {submittedResult.guessLabel ? (
                  <div>
                    <dt>You said</dt>
                    <dd>{read(submittedResult.guessLabel)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Answer</dt>
                  <dd>{read(submittedResult.answerLabel)}</dd>
                </div>
              </dl>
            )}
            <p className="feedback-facts">{fact.charAt(0).toUpperCase() + fact.slice(1)}</p>
            {/* How an estimate or a pin was scored stays folded, where it was. */}
            {submittedResult.detail ? (
              <details className="feedback-more">
                <summary>About this answer</summary>
                <p className="feedback-detail">{read(submittedResult.detail)}</p>
              </details>
            ) : null}
            {submittedResult.hintUsed ? (
              <p className="penalty-note">Hint used: −{formatScore(HINT_PENALTY_POINTS)} points.</p>
            ) : null}
          </section>
        ) : null}
      </div>
        {/* One place for the button that moves the round on, at the foot (board A3): Submit, the map's Drop pin, then
            Next question or See results, each where the last one was. The dock is pinned to the foot of the screen
            and ends above Safari's toolbar. */}
        <div className="actions-row">
          {!submittedResult ? (
            isMap ? (
              // The map or globe draws its own Skip, and Drop pin or Submit, here (surfaces/types.ts: actionsHost).
              <div className="map-actions" ref={setMapActions} />
            ) : (
              <>
                <button type="button" className="button secondary skip" onClick={onSkip}>
                  Skip
                </button>
                <button key="submit" type="submit" className="button primary">
                  Submit
                </button>
              </>
            )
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

      </div>
      </form>

    </>
  );
};
