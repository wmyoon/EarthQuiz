// Stylised people (WM, 7 Dec 2026): rows of small, many-coloured figures say "population" at a glance.
// Drawn here as SVG, so nothing is fetched.

/** One standing figure, 10 × 20 units, its top-left corner at (0, 0). */
export const FIGURE =
  'M5 0.4a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2z' +
  'M1.4 8a1.6 1.6 0 0 1 1.6-1.6h4a1.6 1.6 0 0 1 1.6 1.6v5.4a.7.7 0 0 1-1.4 0V9h-.4v10.2a.9.9 0 0 1-1.8 0V14h-.2v5.2a.9.9 0 0 1-1.8 0V9h-.4v4.4a.7.7 0 0 1-1.4 0z';

export const PEOPLE_COLOURS = ['#2e7bc4', '#7cb342', '#f2822b', '#1fa8a8', '#8e3f8e', '#c0392b', '#f4b829', '#d9572b'];

/** Three figures across and two down, each its own colour; the tile repeats with no seams. */
const TILE_W = 39;
const TILE_H = 46;
const SPOTS = [
  [2, 1],
  [15, 1],
  [28, 1],
  [2, 24],
  [15, 24],
  [28, 24],
] as const;

type PatternProps = { id: string; offset?: number };

/** A fill of people, for an outline's `fill="url(#id)"`. `offset` turns the colours, so neighbours differ. */
export const PeoplePattern = ({ id, offset = 0 }: PatternProps) => (
  <pattern id={id} width={TILE_W} height={TILE_H} patternUnits="userSpaceOnUse">
    {SPOTS.map(([x, y], index) => (
      <path key={index} d={FIGURE} transform={`translate(${x} ${y})`} fill={PEOPLE_COLOURS[(index + offset) % PEOPLE_COLOURS.length]} />
    ))}
  </pattern>
);
