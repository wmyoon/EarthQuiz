// The arrow drawn by hand after a correct answer in the warm-up (WM, 23 Dec 2026): to the Daily's Play after the first,
// for that is what Home is for, and to the Games tab after each later one, with two or three words by it. It is written
// and drawn once, nudges at what it points to, and stays until a hand is on the globe; with reduced motion it is
// simply there. A picture only: it takes no touches, and what it points to is a button and a link already.
import { useLayoutEffect, useState } from 'react';
import { HandWords, TO_GAMES, TO_PLAY } from './handWords';

type Drawn = {
  /** The line and its head, as SVG paths, in px of the window. */
  line: string;
  head: string;
  /** Where the words go: their box's top left, and their size (1: as drawn). Null where the page's own words leave them no room. */
  words: { x: number; y: number; size: number } | null;
};
const n = (value: number): string => value.toFixed(1);
/** px: between the words' box and the banner's own words. */
const CLEAR = 4;
/** px: what the arch over the words needs between the banner's rule and Play. */
const ARCH = 18;

/** The boxes of the banner's words that are seen (not the ones for a screen reader alone, which take room no one sees). */
const wordsOf = (page: Element): DOMRect[] =>
  [...page.querySelectorAll('.daily-line, .feature-title, .daily-says')].flatMap((row) => {
    const boxes: DOMRect[] = [];
    const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (texts.currentNode.parentElement?.closest('.sr-only')) continue;
      const text = document.createRange();
      text.selectNodeContents(texts.currentNode);
      boxes.push(text.getBoundingClientRect());
    }
    return boxes;
  });

/**
 * To Play, from the space between it and the Daily's name. Where that is wide enough: the words, then a short arrow
 * across. Where the name is large (a phone over 640 px tall): the words up against Play, a little smaller if they
 * must be, and the arrow in an arch over them, under the banner's rule. Where there is no room for either (a phone
 * 320 px wide), the short arrow says it alone.
 */
const toPlay = (page: Element): Drawn | null => {
  const banner = page.querySelector('.daily-band')?.getBoundingClientRect();
  const play = page.querySelector('.daily-band .daily-go')?.getBoundingClientRect();
  if (!banner || !play) return null;
  const taken = wordsOf(page);
  const free = (x: number, y: number, size: number): boolean =>
    !taken.some((box) => box.right + CLEAR > x && box.left < x + TO_PLAY.width * size && box.top < y + TO_PLAY.height * size && box.bottom > y);
  const tip = { x: play.left - 5, y: play.top + play.height / 2 + 2 };
  const beside = { x: tip.x - 36 - TO_PLAY.width, y: tip.y - TO_PLAY.height / 2 - 2, size: 1 };
  if (!free(beside.x, beside.y, 1) && play.top - banner.top > ARCH) {
    for (const size of [1, 0.88]) {
      const x = play.left - 7 - TO_PLAY.width * size;
      const y = play.top + (play.height - TO_PLAY.height * size) / 2 + 1;
      if (!free(x, y, size)) continue;
      const from = { x: x + 20, y: play.top - 3 };
      const top = { x: play.left + 26, y: play.top - 3 };
      return {
        line: `M${n(from.x)} ${n(from.y)}C${n(from.x + 14)} ${n(from.y - 15)} ${n(top.x - 16)} ${n(top.y - 17)} ${n(top.x)} ${n(top.y)}`,
        head: `M${n(top.x - 11)} ${n(top.y - 4)}L${n(top.x)} ${n(top.y)}L${n(top.x + 2)} ${n(top.y - 11)}`,
        words: { x, y, size },
      };
    }
  }
  const from = { x: tip.x - 30, y: tip.y + 1 };
  return {
    line: `M${n(from.x)} ${n(from.y)}C${n(from.x + 7)} ${n(from.y - 11)} ${n(from.x + 17)} ${n(from.y - 10)} ${n(tip.x)} ${n(tip.y)}`,
    head: `M${n(tip.x - 10)} ${n(tip.y + 2)}L${n(tip.x)} ${n(tip.y)}L${n(tip.x - 3)} ${n(tip.y - 11)}`,
    words: free(beside.x, beside.y, 1) ? beside : null,
  };
};

/** From the line under the question down to the Games tab: out to the left, once round a small loop, then down. */
const toGames = (page: Element): Drawn | null => {
  const icon = document.querySelector('.tab-bar a svg')?.getBoundingClientRect();
  const row = page.querySelector('.warm-line')?.getBoundingClientRect();
  const left = page.getBoundingClientRect().left;
  if (!icon || !row) return null;
  const tip = { x: icon.right + 9, y: icon.top + 9 };
  const { x, y } = { x: Math.max(tip.x + 66, left + 128), y: row.top + row.height / 2 + 3 };
  return {
    line:
      `M${n(x)} ${n(y)}C${n(x - 12)} ${n(y - 9)} ${n(x - 30)} ${n(y - 9)} ${n(x - 31)} ${n(y + 3)}` +
      `C${n(x - 31)} ${n(y + 13)} ${n(x - 16)} ${n(y + 12)} ${n(x - 18)} ${n(y + 2)}` +
      `C${n(x - 21)} ${n(y - 9)} ${n(tip.x + 24)} ${n(y + 6)} ${n(tip.x)} ${n(tip.y)}`,
    head: `M${n(tip.x + 2)} ${n(tip.y - 11)}L${n(tip.x)} ${n(tip.y)}L${n(tip.x + 12)} ${n(tip.y - 3)}`,
    words: { x: x + 8, y: y - 11, size: 1 },
  };
};

const WORDS: Record<'play' | 'games', HandWords> = { play: TO_PLAY, games: TO_GAMES };

export const HandArrow = ({ to }: { to: 'play' | 'games' }) => {
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const page = document.querySelector('main.front');
      setDrawn(page ? (to === 'play' ? toPlay(page) : toGames(page)) : null);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [to]);
  const words = WORDS[to];
  return (
    <div className="warm-arrow" data-to={to} aria-hidden="true">
      {drawn ? (
        <svg>
          <g className="warm-arrow-drawn">
            <path className="warm-arrow-line" pathLength="1" d={drawn.line} />
            <path className="warm-arrow-head" pathLength="1" d={drawn.head} />
          </g>
        </svg>
      ) : null}
      {drawn?.words ? (
        <svg className="warm-arrow-words" style={{ left: drawn.words.x, top: drawn.words.y, width: words.width * drawn.words.size, height: words.height * drawn.words.size }} viewBox={`0 0 ${words.width * 10} ${words.height * 10}`}>
          <path d={words.d} />
        </svg>
      ) : null}
    </div>
  );
};
