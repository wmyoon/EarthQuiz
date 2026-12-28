// What stands in the globe's place while a Capital Flight question is asked (WM, 28 Dec 2026): the globe is hidden
// until it is asked for, and in its square, on the card, a plane flies from a point named as the question's capital
// towards a question mark in a ring. It tells nothing about where any capital is: the same drawing for every question.
// One flight is 4.4 seconds and then begins again; with Reduce Motion the plane stands still, half way (the styles
// choose which of the two is drawn: styles/capital-flight.css).

/** Seconds: one flight, from the plane appearing to its fading short of the far point. */
const LOOP = 4.4;
/** A flight's moments: the plane appears, flies, stops, stays, fades. */
const TIMES = '0;0.07;0.8;0.92;1';
const EASE = '0 0 1 1;0.45 0 0.55 1;0 0 1 1;0 0 1 1';

/** The drawing is 366 across, the globe's size on an iPhone 16; on a smaller square it is drawn smaller. */
const BOX = 366;
/** The route: from a point at the lower left to one at the upper right. Its length is about 370. */
const ROUTE = 'M46 272 Q146 62 320 120';
const LENGTH = 370;
const FROM = { x: 46, y: 272 };
const TO = { x: 320, y: 120 };
/** The route's first half, and where it ends and which way it points there: for the plane standing still. */
const HALF_ROUTE = 'M46 272 Q96 167 164.5 129';
const HALF = { x: 164.5, y: 129, turn: -29 };
/** A plane seen from above, its nose to the right, about 30 long. */
const PLANE =
  'M15 0C15 1.6 11.5 2.4 8 2.4L2.6 2.4L-5.4 14L-8.8 14L-4.4 2.4L-10.6 2.4L-13.6 6.6L-16 6.6L-14.4 0L-16 -6.6L-13.6 -6.6L-10.6 -2.4L-4.4 -2.4L-8.8 -14L-5.4 -14L2.6 -2.4L8 -2.4C11.5 -2.4 15 -1.6 15 0Z';

type Props = {
  /** The question's capital, named at the point the plane leaves. */
  from: string;
  /** px: the square it is drawn in, the hidden globe's own. */
  size: number;
};

export const FlightPlane = ({ from, size }: Props) => {
  // The capital's name, the question mark and its ring keep their size on the screen, whatever the square's (WM,
  // 28 Dec 2026: a small phone's is 250 px), so they are written larger in a drawing that is drawn smaller.
  const k = BOX / Math.max(1, size);
  // How far along the route the plane goes: its nose (19.5 from its middle) stops 3 short of the ring.
  const far = 1 - (14 * k + 22.5) / LENGTH;
  return (
    <svg className="flight-plane" width={size} height={size} viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true" focusable="false">
      <path className="flight-plane-way" d={ROUTE} />
      <circle className="flight-plane-from" cx={FROM.x} cy={FROM.y} r={7} />
      <circle className="flight-plane-to" cx={TO.x} cy={TO.y} r={14 * k} strokeWidth={2.5 * k} />
      <text className="flight-plane-mark" x={TO.x} y={TO.y + 6 * k} textAnchor="middle" fontSize={17 * k}>
        ?
      </text>
      <text className="flight-plane-name" x={FROM.x - 9} y={FROM.y + 30 * k} fontSize={15 * k}>
        {from}
      </text>
      <g className="flight-plane-moving">
        <path className="flight-plane-flown" d={ROUTE} pathLength={1} strokeDasharray="1" strokeDashoffset="1">
          <animate attributeName="stroke-dashoffset" values={`1;1;${1 - far};${1 - far};${1 - far}`} keyTimes={TIMES} calcMode="spline" keySplines={EASE} dur={`${LOOP}s`} repeatCount="indefinite" />
          <animate attributeName="opacity" values="1;1;1;1;0" keyTimes={TIMES} dur={`${LOOP}s`} repeatCount="indefinite" />
        </path>
        <g opacity="0">
          <path className="flight-plane-craft" d={PLANE} transform="scale(1.3)" />
          <animateMotion rotate="auto" path={ROUTE} keyPoints={`0;0;${far};${far};${far}`} keyTimes={TIMES} calcMode="spline" keySplines={EASE} dur={`${LOOP}s`} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;1;1;1;0" keyTimes={TIMES} dur={`${LOOP}s`} repeatCount="indefinite" />
        </g>
      </g>
      <g className="flight-plane-still">
        <path className="flight-plane-flown" d={HALF_ROUTE} />
        <path className="flight-plane-craft" d={PLANE} transform={`translate(${HALF.x} ${HALF.y}) rotate(${HALF.turn}) scale(1.3)`} />
      </g>
    </svg>
  );
};
