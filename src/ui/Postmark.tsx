// A Passport stamp drawn as a postmark (WM, 21 Dec 2026): a ring, the place's name between two rules, and the UTC day it
// was earned. Shown where a round earns a stamp. Its colour is the accent's: claret on paper, pink in the dark theme.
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

/** `tilt`: a few degrees either way, so a row of stamps looks stamped by hand. Decorative where the text beside it names the place. */
export const Postmark = ({ name, day, tilt = -6, decorative = false }: { name: string; day: string; tilt?: number; decorative?: boolean }) => {
  const lines = postmarkLines(name);
  const two = lines.length > 1;
  const longest = lines.reduce((a, b) => (widthOf(a, 1) >= widthOf(b, 1) ? a : b));
  // As large as fits, up to 13 (one line) or 10 (two); a name too long even at the smallest size is squeezed to the room.
  const size = Math.max(6.5, Math.min(two ? 10 : 13, ROOM / widthOf(longest, 1)));
  const squeeze = (line: string) => (widthOf(line, size) > ROOM ? { textLength: ROOM, lengthAdjust: 'spacingAndGlyphs' as const } : {});
  return (
    <svg
      className="postmark"
      viewBox="0 0 78 78"
      style={{ transform: `rotate(${tilt}deg)` }}
      {...(decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': `${name}, stamped ${postmarkDate(day).replace(/[A-Z]+/, (m) => m[0] + m.slice(1).toLowerCase())}` })}
      focusable="false"
    >
      <circle className="postmark-ring" cx="39" cy="39" r="36" />
      <circle className="postmark-dots" cx="39" cy="39" r="31" />
      <path className="postmark-rule" d={two ? 'M18 27h42M18 52h42' : 'M14 31h50M14 49h50'} />
      <text className="postmark-star" x="39" y={two ? 23 : 26}>
        ★
      </text>
      {lines.map((line, i) => (
        <text key={i} className="postmark-name" x="39" y={two ? 37 + i * 11 : 39 + size * 0.36} style={{ fontSize: size }} {...squeeze(line)}>
          {line}
        </text>
      ))}
      <text className="postmark-date" x="39" y={two ? 63 : 61} style={{ fontSize: two ? 9 : 11 }}>
        {postmarkDate(day)}
      </text>
    </svg>
  );
};
