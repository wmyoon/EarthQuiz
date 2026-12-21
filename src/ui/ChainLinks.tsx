// Size Off's chain, drawn: a link for each right answer, then the broken one that ended it (WM, 16 Dec 2026). A
// long chain winds back and forth in smaller links, so any length fits the same space. The heading beside it says
// the number, so the picture is hidden from screen readers. It builds up link by link, then the last one snaps;
// with reduced motion it is simply there. Its colours are the chain row's (ui/ChainBar.tsx; WM, 21 Dec 2026): links
// past the old best are gold, and China's after the level-up claret. A chain that is a new best ends whole: no
// broken link.
import type { CSSProperties } from 'react';

const WIDTH = 340;
const MAX_HEIGHT = 150;
const BIGGEST = 44;
/** Links this big or bigger stay in one row rather than winding. */
const ONE_ROW = 27;
/** Between one link and the next, and the most the whole chain may take, in ms. */
const STEP = 120;
const LONGEST = 1500;

/** Where a link lies: its middle, and which way the chain runs there. */
type Spot = { x: number; y: number; turn: number };

/** The distance between links that fits `count` of them, and the rows it takes. */
const fit = (count: number): { pitch: number; rows: number; left: number; straight: number } => {
  const inOneRow = Math.min(BIGGEST, WIDTH / (count + 0.8));
  if (inOneRow >= ONE_ROW) return { pitch: inOneRow, rows: 1, left: inOneRow * 0.25, straight: count * inOneRow };
  for (let pitch = BIGGEST; ; pitch *= 0.97) {
    // Room at the right for the turn, and at the left too once there is a third row; never ending on a turn.
    for (const left of [pitch * 0.25, pitch * 1.3]) {
      const straight = WIDTH - left - pitch * 1.3;
      const bend = (Math.PI * pitch * 1.5) / 2;
      const rows = Math.ceil((count * pitch + pitch * 0.4 + bend) / (straight + bend));
      if (rows * pitch * 1.5 <= MAX_HEIGHT && (rows <= 2 || left > pitch)) return { pitch, rows, left, straight };
    }
  }
};

export const chainSpots = (count: number): { pitch: number; height: number; spots: Spot[] } => {
  const { pitch, rows, left, straight } = fit(count);
  const gap = pitch * 1.5;
  const bend = (Math.PI * gap) / 2;
  const spots = Array.from({ length: count }, (_, i): Spot => {
    const at = (i + 0.5) * pitch;
    const row = rows === 1 ? 0 : Math.floor(at / (straight + bend));
    const along = at - row * (straight + bend);
    const way = row % 2 ? -1 : 1;
    const y = pitch * 0.6 + row * gap;
    const start = way === 1 ? left : left + straight;
    if (rows === 1 || along <= straight) return { x: start + way * along, y, turn: way === 1 ? 0 : 180 };
    const angle = (along - straight) / (gap / 2); // round the bend, down to the next row
    return { x: start + way * (straight + (gap / 2) * Math.sin(angle)), y: y + (gap / 2) * (1 - Math.cos(angle)), turn: (way === 1 ? 0 : 180) + (way * angle * 180) / Math.PI };
  });
  return { pitch, height: pitch * 1.2 + (rows - 1) * gap, spots };
};

export const ChainLinks = ({
  length,
  best = null,
  levelUp,
  broken = true,
}: {
  length: number;
  /** The best chain before this one; null if there was none. */
  best?: number | null;
  /** China: the chain at which level 2 began. */
  levelUp?: number;
  /** False for a new best: the chain ends on a whole link. */
  broken?: boolean;
}) => {
  const { pitch, height, spots } = chainSpots(length + (broken ? 1 : 0));
  /** The look of link `n`, counted from 1: as in the chain row. */
  const kind = (n: number): string => (levelUp !== undefined && n > levelUp ? 'chain-link level-2' : best !== null && n > best ? 'chain-link record' : 'chain-link');
  const step = Math.min(STEP, LONGEST / spots.length);
  const [half, r, thick] = [pitch * 0.7, pitch * 0.36, pitch * 0.17];
  const place = ({ x, y, turn }: Spot): string => `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})`;
  /** A line with the page's colour either side of it, so it reads as passing over what is beneath. */
  const over = (d: string) => (
    <>
      <path d={d} className="chain-edge" strokeWidth={thick * 1.8} />
      <path d={d} strokeWidth={thick} />
    </>
  );
  const b = half - r;
  const whole = `M${-b} ${-r}H${b}A${r} ${r} 0 0 1 ${b} ${r}H${-b}A${r} ${r} 0 0 1 ${-b} ${-r}Z`;
  // The near corner of a link, drawn again over the next one: that is what links them.
  const corner = `M0 ${r}H${b}A${r} ${r} 0 0 0 ${half} 0`;
  return (
    <svg className="chain-links" viewBox={`0 0 ${WIDTH} ${height.toFixed(1)}`} aria-hidden="true" focusable="false">
      {spots.map((spot, i) => (
        <g key={i} className="chain-drop" style={{ animationDelay: `${Math.round(200 + i * step)}ms` }}>
          {i < length ? (
            <g className={kind(i + 1)} transform={place(spot)}>
              {over(whole)}
            </g>
          ) : (
            <g className="chain-break" transform={place(spot)}>
              {over(`M${-pitch * 0.08} ${-r}H${-b}A${r} ${r} 0 0 0 ${-b} ${r}H${-pitch * 0.2}`)}
              {/* The half that comes away: it starts closed (the opposite of its own place), then springs open. */}
              <g className="chain-snap" style={{ '--pitch': `${pitch}px`, animationDelay: `${Math.round(500 + i * step)}ms` } as CSSProperties}>
                <g transform={`translate(${pitch * 0.12} ${pitch * 0.04}) rotate(16)`}>
                  <path d={`M${pitch * 0.12} ${-r}H${b}A${r} ${r} 0 0 1 ${b} ${r}H0`} strokeWidth={thick} />
                </g>
              </g>
            </g>
          )}
          {i > 0 ? (
            <g className={kind(i)} transform={place(spots[i - 1])}>
              {over(corner)}
            </g>
          ) : null}
        </g>
      ))}
    </svg>
  );
};
