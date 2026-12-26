// A button that also counts a touch which slid a little on its way (WM, 15 Dec 2026: a light tap on a Quick Pick answer could
// do nothing, so it took a second). The button needs `touch-action: pinch-zoom` as well: without it a slide of about 10 px
// is taken for a scroll, and the browser reports neither a click nor the finger lifting. With it, Safari clicks after a
// slide of up to about 40 px. Chrome still gives up at about 10, so there the lifted finger counts instead.
import { PointerEvent } from 'react';

/** How long the browser has to click before the press counts without it. A click that's coming takes a few milliseconds. */
const CLICK_MS = 60;
let due = 0;

/** Handlers for a button. `act` must ignore a second press for the same thing. */
export const onPress = (act: () => void) => ({
  onClick: (): void => {
    window.clearTimeout(due);
    act();
  },
  onPointerUp: (event: PointerEvent<HTMLElement>): void => {
    if (event.pointerType !== 'touch') return;
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) return; // slid off it
    window.clearTimeout(due);
    due = window.setTimeout(act, CLICK_MS);
  },
});
