// "turn the globe", written by hand under Home's globe (WM, 27 Dec 2026): nothing else says the globe can be turned,
// or that turning it begins the warm-up. Where the warm-up can be played, and once the globe has been left to turn by
// itself for two seconds (engine/warmUp.ts, PROMPT_AFTER_MS), the words are written and an arrow is drawn over them,
// the way the globe turns; the arrow nudges that way three times and rests. The first touch of the globe sends it
// away, as the warm-up's own words come in the same room, which is kept for them: the globe never moves. Touched
// sooner, the globe never has it. With reduced motion it is simply there, and simply gone.
// While the join window lies over Home the two seconds wait for it to close, and they wait for the warm-up to have
// something to ask (useWarmUp.ts). A picture only: it takes no touches, and a screen reader has the globe's own label
// for what the keys do. `data-attract` is for the browser tests: how the globe stands, as the two seconds count from it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { betaStatus, useBeta } from '../beta/state';
import { BETA_ON } from '../beta/switch';
import { Attract, PROMPT_AFTER_MS } from '../engine/warmUp';
import { TURN_THE_GLOBE } from './handWords';

// Where it is drawn, as on the mock-up WM chose (layout B): px down from the top of the room kept under the globe, and
// across from the middle of the page.
/** The arrow reaches this far each side of the middle: this share of the globe's width, and no further than `most`. */
const REACH = { ofGlobe: 0.24, most: 78 };
/** px: the arrow's box is this tall, and this much wider than the arrow at each end, for its head and the nudge. */
const ARROW = { height: 34, spare: 8 };
/** The words: their line is this far down, their ink's box is this far left of the middle and above the line, and they lean. */
const WORDS = { line: 62, left: 69.2, above: 20.1, lean: -1.6 };

const n = (value: number): string => value.toFixed(1);

export const TurnPrompt = ({ attract }: { attract: Attract }) => {
  const beta = useBeta();
  // The join window lies over Home until it is answered (Root.tsx).
  const covered = BETA_ON && betaStatus(beta) !== 'joined';
  const [shown, setShown] = useState(false);
  // The two seconds run while the globe is there, untouched and in view; they start again when it begins to turn.
  const waits = !shown && !covered && (attract === 'still' || attract === 'turning');
  useEffect(() => {
    if (!waits) return undefined;
    const timer = window.setTimeout(() => setShown(true), PROMPT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [waits, attract]);

  // The globe's width, for the arrow's: read from the globe over this, whenever it changes.
  const here = useRef<HTMLDivElement | null>(null);
  const [globe, setGlobe] = useState(0);
  useLayoutEffect(() => {
    const box = here.current?.parentElement?.querySelector('.hero-globe-box');
    if (!box) return undefined;
    const read = (): void => setGlobe(box.getBoundingClientRect().width);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const reach = Math.min(REACH.most, globe * REACH.ofGlobe);
  const side = reach + ARROW.spare;
  const words = TURN_THE_GLOBE;
  return (
    <div className={attract === 'over' ? 'turn-prompt turn-prompt-gone' : 'turn-prompt'} data-attract={attract} aria-hidden="true" ref={here}>
      {shown && globe > 0 ? (
        <>
          <svg className="turn-arrow" style={{ left: `calc(50% - ${n(side)}px)`, width: side * 2, height: ARROW.height }} viewBox={`${n(-side)} 0 ${n(side * 2)} ${ARROW.height}`}>
            <g className="turn-arrow-drawn">
              <path className="turn-arrow-line" pathLength="1" d={`M${n(-reach)} 10C${n(-reach * 0.45)} 28 ${n(reach * 0.4)} 29 ${n(reach)} 8`} />
              <path className="turn-arrow-head" pathLength="1" d={`M${n(reach - 12)} 5L${n(reach)} 8L${n(reach - 5)} 19`} />
            </g>
          </svg>
          <svg
            className="turn-words"
            style={{
              left: `calc(50% - ${WORDS.left}px)`,
              top: WORDS.line - WORDS.above,
              width: words.width,
              height: words.height,
              transform: `rotate(${WORDS.lean}deg)`,
              transformOrigin: `${WORDS.left}px ${WORDS.above}px`,
            }}
            viewBox={`0 0 ${words.width * 10} ${words.height * 10}`}
          >
            <path d={words.d} />
          </svg>
        </>
      ) : null}
    </div>
  );
};
