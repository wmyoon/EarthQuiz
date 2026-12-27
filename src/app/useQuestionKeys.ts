// A question worked from the keyboard: where the focus goes as it comes and is answered, and the keys that pick one of
// four names.
import { RefObject, useEffect, useRef } from 'react';
import { scrollBehavior } from './roundHelpers';
import { GeoUnitRecord, QuestionResult, QuizDimension } from '../types';

type Parts = {
  card: RefObject<HTMLElement | null>;
  /** The field that opens the list of names. */
  picker: RefObject<HTMLButtonElement | null>;
  answer: RefObject<HTMLDivElement | null>;
  next: RefObject<HTMLButtonElement | null>;
};
/** What the focus follows: it moves when any of these changes. */
type Moment = { inRound: boolean; index: number; unitId?: string; dimension: QuizDimension | null; result: QuestionResult | null; intro: boolean };

/** Focus the answer on each new question, then "Next" once feedback shows, so a desktop player can answer → Enter →
 * Enter. On phones, bring the question card into view. A question replaced at the same number (another tab dealt a new
 * one: Gate 2, R12-3) is a new question too: its field is a new element, and the old one took the focus with it. */
export const useQuestionFocus = ({ card, picker, answer, next }: Parts, { inRound, index, unitId, dimension, result, intro }: Moment): void => {
  useEffect(() => {
    if (!inRound) return;

    if (result) {
      next.current?.focus({ preventScroll: true });
      // Feedback sits above Next; make sure both are visible (they can land below the fold).
      next.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
      return;
    }

    if (card.current && card.current.getBoundingClientRect().top < 0) {
      card.current.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    }
    // Skip the dial and the map on touch screens, where a focus ring only looks like an error state.
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const field = picker.current ?? (coarse ? null : answer.current);
    if (field) {
      field.focus({ preventScroll: true });
    } else {
      // Map / multiple-choice: move focus off the stale button onto the question itself
      // (the option group, not an option, so Enter submits rather than re-picking option 1).
      const target = card.current?.querySelector<HTMLElement>(coarse ? '.dimension-picker' : '.world-map, .dimension-picker');
      target?.focus({ preventScroll: true });
    }
  }, [card, picker, answer, next, inRound, index, unitId, dimension, result, intro]);
};

/** Number keys pick one of the names; Enter submits. */
export const useChoiceKeys = ({ active, options, onChoose, form }: {
  active: boolean;
  options: GeoUnitRecord[];
  onChoose: (id: string) => void;
  form: RefObject<HTMLFormElement | null>;
}): void => {
  const choose = useRef(onChoose);
  useEffect(() => {
    choose.current = onChoose;
  });
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < options.length) {
        choose.current(options[index].id);
        return;
      }
      // Enter submits, unless a button has focus (then the button's own click wins).
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        form.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, options, form]);
};
