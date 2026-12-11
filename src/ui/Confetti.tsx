// A burst of confetti behind a card's words, once (a league just joined). Decoration only; none with reduced motion (beta.css).
const PIECES = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 37 + 5) % 98}%`, // spread, with no pattern to see
  delay: `${((i * 7) % 10) * 60}ms`,
  turn: `${(i % 2 ? 1 : -1) * (180 + ((i * 53) % 240))}deg`,
  colour: `var(--confetti-${(i % 3) + 1})`,
}));

export const Confetti = () => (
  <div className="confetti" aria-hidden="true">
    {PIECES.map(({ left, delay, turn, colour }, i) => (
      <span key={i} style={{ left, animationDelay: delay, background: colour, ['--turn' as string]: turn }} />
    ))}
  </div>
);
