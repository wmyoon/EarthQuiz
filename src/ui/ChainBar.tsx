// Size Off's chain while it is being built (WM, 20, 21 and 24 Dec 2026), in the round's head (.pair-head in styles.css):
// its length, large, at the end of the question's line, where Quick Pick has its seconds; under that a row of links, and
// the best. Solid links are this run; outlined ones are what is left to reach the best. Past the best the new links are
// gold, and the best gives way to "New best", also in gold. A long chain shows its latest links. In China, links after the
// level-up are claret, and a tag says Level 2. A screen reader gets the two numbers; the picture is hidden from it.

/** The most links drawn at once. */
const MAX = 11;
const PITCH = 20;
const HEIGHT = 28;

/** The links drawn for a chain of `chain` with a best of `best`: the first and last, counted from 1. */
export const chainWindow = (chain: number, best: number): { first: number; last: number } => {
  const total = Math.max(chain, best, 1);
  const first = total > MAX ? Math.max(1, Math.min(chain - 7, total - MAX + 1)) : 1;
  return { first, last: Math.min(total, first + MAX - 1) };
};

export const ChainBar = ({
  chain,
  best,
  levelUp,
}: {
  chain: number;
  /** The best chain before this run; null if there is none yet. */
  best: number | null;
  /** China: the chain at which level 2 began. */
  levelUp?: number;
}) => {
  const top = best ?? 0;
  const { first, last } = chainWindow(chain, top);
  const links = Array.from({ length: last - first + 1 }, (_, k) => first + k);
  const width = links.length * PITCH + 16;
  const record = best !== null && chain > best;
  return (
    <div className={record ? 'chain-bar record' : 'chain-bar'}>
      <span className="sr-only">{`Chain ${chain}, best ${best ?? 'none yet'}`}</span>
      {/* Keyed by the number, so each new one pops. */}
      <span key={chain} className="chain-bar-count" aria-hidden="true">
        {chain}
      </span>
      <div className="chain-bar-row">
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} width={width} height={HEIGHT} aria-hidden="true" focusable="false">
          {links.map((i) => {
            const x = 4 + (i - first) * PITCH;
            const done = i <= chain;
            const kind = !done ? 'ahead' : levelUp !== undefined && i > levelUp ? 'level-2' : best !== null && i > best ? 'record' : 'made';
            // The newest link snaps on: keyed by its number, so each one is animated once.
            return (
              <g key={i} className={`chain-bar-link ${kind}${done && i === chain ? ' newest' : ''}`}>
                {i % 2 ? (
                  <rect x={x} y={6} width={28} height={16} rx={8} strokeWidth={4} strokeDasharray={done ? undefined : '4 4'} />
                ) : (
                  <line x1={x + 1} y1={14} x2={x + 27} y2={14} strokeWidth={5} strokeLinecap="round" strokeDasharray={done ? undefined : '1 7'} />
                )}
              </g>
            );
          })}
        </svg>
        {levelUp !== undefined ? <span className="level-tag">Level 2</span> : null}
        {top > 0 || record ? (
          <span className="chain-bar-best" aria-hidden="true">
            {record ? 'New best' : `Best ${top}`}
          </span>
        ) : null}
      </div>
    </div>
  );
};
