// The warm-up's words under Home's globe, laid out as the Daily's banner over it is: what it is in small capitals, a
// headline with a button on its right, and one line under them (approved by WM on 23 Dec 2026). The page has one claret
// button, the Daily's Play, so Guess is that button's twin in outline. It isn't there until the globe is first touched;
// its room is kept, so the globe never moves, and until then has the words that say the globe turns (TurnPrompt.tsx).
// How it is played: useWarmUp.ts.
import { useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { headline, lineOf, WARM_UP_SAYS } from '../engine/warmUp';
import { Fireworks } from './Fireworks';
import { HandArrow } from './HandArrow';
import type { WarmUpHere } from './useWarmUp';

/** Rem: the headline as large as it fits beside the button on one line, from the first of these to the second; then on two lines, down to the third. */
const SIZES = { largest: 1.625, oneLine: 1.3125, least: 1.0625 };
/** The same on a short phone (home.css). */
const LARGEST_SHORT = 1.5;
const STEP = 0.0625;

/** Sets the headline's size: a long name goes on two lines rather than small on one. */
const fit = (box: HTMLElement): void => {
  const words = box.lastElementChild as HTMLElement;
  const fits = (): boolean => words.scrollWidth <= words.clientWidth && words.offsetHeight <= box.clientHeight;
  const tries = (from: number, to: number): boolean => {
    for (let size = from; size >= to - 1e-6; size -= STEP) {
      box.style.fontSize = `${size}rem`;
      if (fits()) return true;
    }
    return false;
  };
  words.style.whiteSpace = 'nowrap';
  if (tries(window.matchMedia('(max-height: 640px)').matches ? LARGEST_SHORT : SIZES.largest, SIZES.oneLine)) return;
  words.style.whiteSpace = 'normal';
  tries(SIZES.oneLine, SIZES.least);
};

export const WarmUp = ({ warm }: { warm: WarmUpHere }) => {
  const { now, ready, onGuess, nameOf, whereAsked } = warm;
  const says = headline(now);
  const line = lineOf(now, nameOf);
  const name = useRef<HTMLParagraphElement | null>(null);
  useLayoutEffect(() => {
    const again = (): void => {
      if (name.current) fit(name.current);
    };
    again();
    window.addEventListener('resize', again);
    // The headline's own typeface may still be on its way at the first question.
    document.fonts?.ready.then(again).catch(() => undefined);
    return () => window.removeEventListener('resize', again);
  }, [says, now.phase]);
  /** The place asked for, on the screen: in the picture of the globe over these words. */
  const from = useCallback(() => {
    const at = whereAsked();
    const globe = name.current?.closest('main')?.querySelector('.hero-globe-box')?.getBoundingClientRect();
    return at && globe ? { x: globe.left + globe.width / 2 + at.x, y: globe.top + globe.height / 2 + at.y, size: globe.width } : null;
  }, [whereAsked]);
  const begun = now.phase !== 'idle';
  return (
    <>
      <section className={begun ? 'warm-up' : 'warm-up warm-up-waits'} aria-label="Warm-up">
        <p className="warm-kind">{WARM_UP_SAYS}</p>
        <div className="warm-row">
          <p className="warm-name" ref={name} aria-live="polite">
            {now.phase === 'done' ? <span className="warm-swatch warm-found" /> : null}
            <span>{says}</span>
          </p>
          {/* Not disabled while there is nothing to answer with, only said to be: a keyboard's place on the page would be lost. */}
          <button type="button" className="daily-go warm-go" aria-disabled={!ready} onClick={onGuess}>
            Guess
          </button>
        </div>
        <p className={line.strong ? 'warm-line warm-line-strong' : 'warm-line'} aria-live="polite">
          {line.swatch ? <span className={line.swatch === 'found' ? 'warm-swatch warm-found' : 'warm-swatch warm-chosen'} /> : null}
          <span>{line.text}</span>
        </p>
      </section>
      {/* Over the whole screen, the tab bar too, which the page itself lies under. */}
      {createPortal(
        <>
          <Fireworks burstOf={now.correct} from={from} />
          {now.arrow ? <HandArrow key={now.correct} to={now.arrow} /> : null}
        </>,
        document.body,
      )}
    </>
  );
};
