// The question on screen in a Classic, Daily, Pinpoint or Review round: the prompt and hint, the outline,
// map or options, the answer form, and the answer dock: an estimate's dial (for a
// number), the feedback, and at the foot the one place for the button that moves the round on: Skip and Submit
// (or the map's Drop pin), then Next question or See results (board A3; WM, 23 Dec 2026).
import { AwayNote } from '../ui/AwayNote';
import { ScoreChip } from '../ui/ScoreChip';
import { Dispatch, FormEvent, ReactNode, RefObject, useEffect, useState } from 'react';
import { PlaceOutline } from '../components/OutlinePreview';
import { figureIn } from '../engine/estimateScale';
import { dimensionLabel, questionHint, questionPrompt } from '../engine/questions';
import { figureSource } from '../engine/sources';
import type { RoundQuestion } from '../engine/picker';
import { HINT_MARKS, markText, ROUND_MAX } from '../engine/scoring';
import { areaText, areaUnit, inMeasure } from '../lib/measure';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { LocationSurface } from '../surfaces/LocationSurface';
import type { MapGame } from '../store/progress';
import type { MapKind } from '../surfaces/MapOptions';
import type { PinMethod, SurfaceProps, SurfaceReveal } from '../surfaces/types';
import type { GeoScope, GeoUnitRecord } from '../types';
import { Dial } from '../ui/Dial';
import { EstimateScale } from '../ui/EstimateScale';
import { useMeasure } from '../ui/measure';
import { NamePicker, PickerOption } from '../ui/NamePicker';
import type { RoundAction, RoundState } from './roundReducer';
import {
  answerFieldLabel,
  bandClass,
  isPicked,
  ROUND_LENGTH_LABEL,
  scopeLabel,
} from './roundHelpers';
import { prefetchOutlines } from './useOutlines';

/** The elements App focuses and submits from outside (keyboard flow, the map's own Submit). */
export type QuestionRefs = {
  form: RefObject<HTMLFormElement | null>;
  /** An estimate's dial. */
  answerInput: RefObject<HTMLDivElement | null>;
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
  /** The Daily offers no hint (WM, 22 Dec 2026). One taken in an older copy of the app still shows, and still costs. */
  noHint?: boolean;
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
  borderless: SurfaceProps['borderless'];
  locationReveal: SurfaceReveal | null;
  pinDescription: string | undefined;
  refs: QuestionRefs;
  /** True for the second tap of a fast double tap that showed this question. */
  isGhostTap: () => boolean;
  onPin: SurfaceProps['onGuess'];
  onPinMethod: (method: PinMethod) => void;
  /** Told which map a location question is on, the globe or the flat one, and when that changes. */
  onMapKind?: (map: MapKind) => void;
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
  noHint,
  rule,
  onReady,
  choiceOptions,
  pickerOptions,
  cityOptions,
  contextGeometries,
  borderless,
  locationReveal,
  pinDescription,
  refs,
  isGhostTap,
  onPin,
  onPinMethod,
  onMapKind,
  onSubmit,
  onSkip,
  onNext,
}: Props) => {
  const { textGuess, choiceGuessId, locationGuess, hintUsed, submitted: submittedResult, inputError } = round;
  const { form: formRef, answerInput: answerInputRef, pickerButton: pickerButtonRef, nextButton: nextButtonRef } = refs;
  const currentDimension = question.dimension;
  const activeUnit = question.unit;
  const questionIndex = round.index;
  const roundQuestions = round.questions;
  const measure = useMeasure();
  /** A question, an answer or its feedback, all made in kilometres, in the player's units. */
  const read = (text: string): string => inMeasure(text, measure);
  const isNumericQuestion = currentDimension === 'population' || currentDimension === 'area';
  /** What was said to an estimate, in the answer's own unit (km² for an area); null when it was skipped. */
  const estimate = isNumericQuestion && submittedResult ? figureIn(submittedResult.guessLabel) : null;
  const chineseNameDisplay =
    currentDimension === 'chineseName' && activeUnit.nameLocal ? shortChineseName(activeUnit.nameLocal) : '';
  const picked = isPicked(currentDimension);
  const source = figureSource(currentDimension, activeUnit);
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
  // Where a map question's own buttons go (Skip, and Drop pin or Submit): the foot, where every other question has
  // its Submit. State, not a ref, so the map draws them once the place exists.
  const [mapActions, setMapActions] = useState<HTMLElement | null>(null);
  const isMap = currentDimension === 'location';
  // What the place is, shown with the answer. The name is in the question or the answer already, and so is the figure an
  // estimate asked for; the name in its own writing leads where there is one.
  const fact = [
    activeUnit.nameLocal && activeUnit.nameLocal !== activeUnit.name ? activeUnit.nameLocal : '',
    `capital ${activeUnit.capitalPrimary}`,
    currentDimension === 'population' ? '' : `${formatNumber(activeUnit.population.value)} people (${activeUnit.population.refDate.slice(0, 4)})`,
    currentDimension === 'area' ? '' : areaText(activeUnit.areaKm2.value, measure),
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
        {noHint ? null : (
          <button
            type="button"
            className="hint-button"
            onClick={() => dispatch({ type: 'hint' })}
            disabled={hintUsed}
            style={submittedResult ? { visibility: 'hidden' } : undefined}
          >
            {/* Both labels share one cell, the unused one hidden, so the button keeps its width. */}
            <span className="hint-label" style={hintUsed ? { visibility: 'hidden' } : undefined}>
              Hint −{HINT_MARKS}
            </span>
            <span className="hint-label" style={hintUsed ? undefined : { visibility: 'hidden' }}>
              Hint shown
            </span>
          </button>
        )}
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
          borderless={borderless}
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
          onMapKind={onMapKind}
          onReady={onReady}
          actionsHost={mapActions}
        />
      ) : null}

      <form ref={formRef} className="answer-form" onSubmit={onSubmit} noValidate>
        {/* Once the answer is in, the feedback's "You said" takes the field's place. */}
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
        {/* An estimate's dial (Population, Area) is in the dock, with Submit under it. Once the answer is in, the
            answer's scale takes its place (ui/EstimateScale.tsx). Its figure is kept as the round's text, in the player's own unit. */}
        {isNumericQuestion && !submittedResult ? (
          <div className="answer-entry">
            <Dial
              key={`${questionIndex}:${activeUnit.id}:${measure}`}
              kind={currentDimension === 'population' ? 'population' : measure === 'imperial' ? 'areaMiles' : 'area'}
              unit={currentDimension === 'population' ? 'people' : areaUnit(measure)}
              label={read(answerFieldLabel(currentDimension, scope))}
              value={textGuess.trim() ? Number(textGuess) : null}
              onChange={(value) => dispatch({ type: 'text', value: String(value) })}
              dialRef={answerInputRef}
              describedBy={inputError ? 'answer-error' : undefined}
              invalid={Boolean(inputError)}
            />
            {inputError ? (
              <p id="answer-error" className="error-text" role="alert">
                {inputError}
              </p>
            ) : null}
          </div>
        ) : null}
        {/* What is missing ("Tap the map to drop your pin first."), over the button. An estimate's is under its dial. */}
        {inputError && !isNumericQuestion ? (
          <p id="answer-error" className="error-text" role="alert">
            {inputError}
          </p>
        ) : null}

      <div aria-live="polite" className="feedback-slot">
        {submittedResult ? (
          <section className={`feedback ${bandClass(submittedResult.finalScore)}`}>
            <div className="feedback-row">
              {/* The disc, what happened, and under it the mark in words with its medal: "4 out of 10 · bronze" (board S2). */}
              <ScoreChip score={submittedResult.finalScore} drawn />
              <p>
                <strong>{read(submittedResult.feedback)}</strong>
                <span className="feedback-mark">{markText(submittedResult.finalScore)}</span>
              </p>
            </div>
            {estimate ? (
              <EstimateScale
                guess={estimate}
                actual={currentDimension === 'population' ? activeUnit.population.value : activeUnit.areaKm2.value}
                said={read(submittedResult.guessLabel)}
                answer={read(submittedResult.answerLabel)}
              />
            ) : submittedResult.rawScore === ROUND_MAX && !isNumericQuestion ? (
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
            {source ? <p className="feedback-source">Source: {source}</p> : null}
            <p className="feedback-facts">{fact.charAt(0).toUpperCase() + fact.slice(1)}</p>
            {/* How an estimate or a pin is marked is not here (WM, 24 Dec 2026): the map has the room. It is in the answer's
                own window after the round, and in How scoring works. */}
            {submittedResult.hintUsed ? <p className="penalty-note">Hint used: −{HINT_MARKS} marks.</p> : null}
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
