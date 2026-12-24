// One row of letters, A to Z, under the list a name is picked from (WM, 24 Dec 2026): a finger slid along it takes the
// list to each letter it passes, and the letter under the finger is shown above it. A tap on a letter works too, as
// does a keyboard. The row is under the names, so the hand that slides doesn't cover them.
import { PointerEvent, useMemo, useRef, useState } from 'react';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

type Props = {
  /** The letters that have names, in order. The others are greyed. */
  letters: string[];
  /** The letter the list is at. */
  at: string;
  onJump: (letter: string) => void;
};

export const LetterRow = ({ letters, at, onJump }: Props) => {
  const row = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const has = useMemo(() => new Set(letters), [letters]);
  /** The letter at this place in the row. One with no names gives the one before it, as the list would. */
  const under = (x: number): string => {
    const box = row.current!.getBoundingClientRect();
    let i = Math.min(ALPHABET.length - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * ALPHABET.length)));
    while (i > 0 && !has.has(ALPHABET[i])) i -= 1;
    return has.has(ALPHABET[i]) ? ALPHABET[i] : letters[0];
  };
  const slide = (event: PointerEvent): void => {
    const letter = under(event.clientX);
    if (letter === held) return;
    setHeld(letter);
    onJump(letter);
  };
  return (
    <div
      ref={row}
      className="letter-row"
      role="group"
      aria-label="Jump to a letter"
      onPointerDown={(event) => {
        // The row keeps the finger even when it strays above or below.
        event.currentTarget.setPointerCapture(event.pointerId);
        slide(event);
      }}
      onPointerMove={(event) => {
        if (held) slide(event);
      }}
      onPointerUp={() => setHeld(null)}
      onPointerCancel={() => setHeld(null)}
    >
      {ALPHABET.map((letter, i) => (
        <button key={letter} type="button" disabled={!has.has(letter)} aria-current={letter === at ? 'true' : undefined} onClick={() => onJump(letter)}>
          {letter}
          {held === letter ? (
            <b className="letter-bubble" data-edge={i < 2 ? 'left' : i > ALPHABET.length - 3 ? 'right' : undefined} aria-hidden="true">
              {letter}
            </b>
          ) : null}
        </button>
      ))}
    </div>
  );
};
