// What "Study" opens after a round (WM, 7 Dec 2026: "'Study' does not seem to relate consistently to the
// questions answered"). It used to open the round's first place, whatever happened to it. Now it opens
// the place you did worst on (the earliest, on a tie), and the button names it, so you know what you
// will see. Every place in a round summary also links to its own Learn page.

/** The id of the place to study: the lowest score, the earliest on a tie; undefined for an empty round. */
export const placeToStudy = <T>(items: readonly T[], id: (item: T) => string, score: (item: T, index: number) => number): string | undefined => {
  let best: { id: string; score: number } | undefined;
  items.forEach((item, index) => {
    const s = score(item, index);
    if (!best || s < best.score) best = { id: id(item), score: s };
  });
  return best?.id;
};
