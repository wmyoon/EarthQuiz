// Stylised people (WM, 7 Dec 2026): rows of small figures say "population" at a glance. They take the colour of what
// they are drawn in (WM, 24 Dec 2026: they were many-coloured). Drawn here as SVG, so nothing is fetched.

/** One standing figure, 10 × 20 units, its top-left corner at (0, 0). */
export const FIGURE =
  'M5 0.4a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2z' +
  'M1.4 8a1.6 1.6 0 0 1 1.6-1.6h4a1.6 1.6 0 0 1 1.6 1.6v5.4a.7.7 0 0 1-1.4 0V9h-.4v10.2a.9.9 0 0 1-1.8 0V14h-.2v5.2a.9.9 0 0 1-1.8 0V9h-.4v4.4a.7.7 0 0 1-1.4 0z';

/** A fill of people, for an outline's `fill="url(#id)"`: one figure and the room round it, over and over. */
export const PeoplePattern = ({ id }: { id: string }) => (
  <pattern id={id} width={13} height={23} patternUnits="userSpaceOnUse" patternTransform="scale(1.05)">
    <path d={FIGURE} transform="translate(2 1)" />
  </pattern>
);
