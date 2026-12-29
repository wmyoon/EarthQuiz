// A Passport stamp drawn as a postmark (WM, 21 Dec 2026): a ring, the place's name between two rules, and the UTC day it
// was earned. Shown where a round earns one, in the Passport and on Results. The accent's colour: claret, pink in the dark
// theme. A region's window draws its other places too (WM, 28 Dec 2026): a started one in the lighter colour, with no day
// yet, and one not started as a thin dashed ring round its name.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-20" → "20 DEC". The day is a UTC day already, so it is read as written, never through the local clock. */
export const postmarkDate = (day: string): string => `${Number(day.slice(8, 10))} ${(MONTHS[Number(day.slice(5, 7)) - 1] ?? '').toUpperCase()}`;

/** One line, or two where the name has a space and is too long for one: split at the space nearest its middle. */
export const postmarkLines = (name: string): string[] => {
  const text = name.trim().toUpperCase();
  if ([...text].length <= 8 || !text.includes(' ')) return [text];
  let best = -1;
  for (let i = text.indexOf(' '); i !== -1; i = text.indexOf(' ', i + 1)) {
    if (best === -1 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2)) best = i;
  }
  return [text.slice(0, best), text.slice(best + 1)];
};

// The room a line has inside the ring, in the drawing's 78 units, and about how wide a capital is per unit of type size
// (wider for Chinese characters).
const ROOM = 54;
const widthOf = (line: string, size: number): number => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? 1.05 : ch === ' ' ? 0.3 : 0.68), 0) * size;

/** The tilt of a row's nth stamp: a few degrees either way, so the row looks stamped by hand. */
const TILTS = [-7, 5, -3, 6, -5];
export const tiltOf = (n: number): number => TILTS[n % TILTS.length];

/** What a screen reader hears: "France, stamped 2 Dec", "Germany, started", "Malta, not stamped yet". */
export const postmarkLabel = (name: string, day?: string, started = false): string =>
  day ? `${name}, stamped ${postmarkDate(day).replace(/[A-Z]+/, (m) => m[0] + m.slice(1).toLowerCase())}` : `${name}, ${started ? 'started' : 'not stamped yet'}`;

type Props = {
  name: string;
  /** The UTC day it was stamped. None: it isn't yet. */
  day?: string;
  /** With no day: answered well once already. */
  started?: boolean;
  tilt?: number;
  /** Where the text beside it names the place. */
  decorative?: boolean;
};

export const Postmark = ({ name, day, started = false, tilt = -6, decorative = false }: Props) => {
  const bare = !day && !started;
  const lines = postmarkLines(name);
  const two = lines.length > 1;
  const longest = lines.reduce((a, b) => (widthOf(a, 1) >= widthOf(b, 1) ? a : b));
  // As large as fits, up to 13 (one line) or 10 (two); a name too long even at the smallest size is squeezed to the room.
  const size = Math.max(6.5, Math.min(two ? 10 : 13, ROOM / widthOf(longest, 1)));
  const squeeze = (line: string) => (widthOf(line, size) > ROOM ? { textLength: ROOM, lengthAdjust: 'spacingAndGlyphs' as const } : {});
  return (
    <svg
      className={day ? 'postmark' : `postmark postmark-${started ? 'started' : 'none'}`}
      viewBox="0 0 78 78"
      style={{ transform: `rotate(${tilt}deg)` }}
      {...(decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': postmarkLabel(name, day, started) })}
      focusable="false"
    >
      <circle className="postmark-ring" cx="39" cy="39" r="36" />
      {bare ? null : (
        <>
          <circle className="postmark-dots" cx="39" cy="39" r="31" />
          <path className="postmark-rule" d={two ? 'M18 27h42M18 52h42' : 'M14 31h50M14 49h50'} />
          <text className="postmark-star" x="39" y={two ? 23 : 26}>
            ★
          </text>
        </>
      )}
      {lines.map((line, i) => (
        <text key={i} className="postmark-name" x="39" y={two ? 37 + i * 11 : 39 + size * 0.36} style={{ fontSize: size }} {...squeeze(line)}>
          {line}
        </text>
      ))}
      {day ? (
        <text className="postmark-date" x="39" y={two ? 63 : 61} style={{ fontSize: two ? 9 : 11 }}>
          {postmarkDate(day)}
        </text>
      ) : null}
    </svg>
  );
};
