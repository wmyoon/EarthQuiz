// Size Off's pair (WM, 24 Dec 2026): two outlines side by side on the maps' sea, and their names in a window over its
// foot, as Quick Pick's. Each half is one button, from the outline down to its name. Before the answer each outline fills
// its half (not to scale), full of people if that is the question. The answer shrinks both to true relative scale, the
// bigger place in the maps' claret, and the window then holds what came of it and Next, at the same size. The names
// come up under the outlines, into room kept for them from the start, so nothing else moves.
import { CSSProperties, RefObject, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { metricValue, Pair, winner } from '../engine/bigger';
import { geometryToFittedPath, outlineExtent } from '../lib/geo';
import { shortChineseName, shortEnglishName } from '../lib/strings';
import { GeoUnitRecord, RegionGeometry } from '../types';
import { AwayNote } from '../ui/AwayNote';
import { MetricIcon } from '../ui/MetricIcon';
import { FIGURE, PeoplePattern } from '../ui/people';
import { onPress } from '../ui/press';

/** What is drawn for a place: undefined until it comes, null if it can't be had (its name still plays). */
export type PairShape = { geometry: RegionGeometry; counted?: RegionGeometry; wholeFigures?: true } | null | undefined;

/** The reveal (WM, 9 Dec 2026): the shapes shrink to one scale, and the rows of people to their share. */
const REVEAL_MS = 900;
const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** Room round an outline in its box, for its edge. */
const PAD = 3;
/** The figures in a full row of people, spread across the whole box: the larger population's. */
const ROW_FIGURES = 16;

/** The reveal's progress, 0 → 1 (eased) over REVEAL_MS once `on`, for each pair; at once with reduced motion. */
const useReveal = (on: boolean, pair: Pair): number => {
  const [progress, setProgress] = useState(1);
  // A layout effect, so the first frame after answering is already the start of the reveal.
  useLayoutEffect(() => {
    if (!on) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setProgress(1);
      return undefined;
    }
    let frame = 0;
    const begin = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - begin) / REVEAL_MS);
      setProgress(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setProgress(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on, pair]);
  return ease(progress);
};

type Box = { w: number; h: number };

/** The size (CSS px) of the box the first outline is drawn in; the second's is the same. */
const useBox = (): [RefObject<HTMLSpanElement | null>, Box | null] => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = (): void => {
      const { clientWidth: w, clientHeight: h } = el;
      if (w > 0 && h > 0) setBox((was) => (was?.w === w && was.h === h ? was : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, box];
};

/** The scale at which each outline fills its box (0 for one that isn't here). The smaller of the two fits both. */
const useFits = (shapes: PairShape[], box: Box | null): number[] =>
  useMemo(
    () =>
      shapes.map((shape) => {
        if (!shape || !box) return 0;
        const { width, height } = outlineExtent(shape.geometry);
        return Math.min((box.w - PAD * 2) / width, (box.h - PAD * 2) / height);
      }),
    [shapes, box],
  );

type OutlineProps = {
  shape: PairShape;
  box: Box;
  metric: Pair['metric'];
  scale: number;
  /** Once answered: the bigger place, or the other one. */
  result?: 'right' | 'other';
  /** The reveal: how many times its final size the shape is just now, and how much of the box the row of people takes. */
  zoom?: number;
  row?: number;
};

const PairOutline = ({ shape, box: { w, h }, metric, scale, result, zoom = 1, row = 1 }: OutlineProps) => {
  const id = `people${useId().replace(/:/g, '')}`;
  const people = metric === 'population';
  const drawn = useMemo(() => {
    if (!shape) return null;
    const draw = (part?: RegionGeometry): string => geometryToFittedPath(shape.geometry, w, h, PAD, scale, part);
    // An island drawn whole: the part that is the place, over all of it in grey (Cyprus; Sint Maarten and Saint Martin).
    // People fill that part too, unless the place's figures are for the whole island (Cyprus): then they fill all of it.
    return { whole: draw(), counted: shape.counted && !(people && shape.wholeFigures) ? draw(shape.counted) : undefined };
  }, [shape, w, h, scale, people]);
  const transform = Math.abs(zoom - 1) < 0.001 ? undefined : `translate(${w / 2} ${h / 2}) scale(${zoom.toFixed(4)}) translate(${-w / 2} ${-h / 2})`;
  const step = w / ROW_FIGURES;
  const size = Math.min(1.25, (step - 1) / 10);
  const length = Math.max(2, w * row);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false" className={`pair-outline ${metric}${result ? ` ${result}` : ''}`} style={{ '--zoom': zoom } as CSSProperties}>
      {drawn ? <path className={drawn.counted ? 'pair-shape partly' : 'pair-shape'} d={drawn.whole} transform={transform} /> : null}
      {drawn?.counted ? <path className="pair-shape" d={drawn.counted} transform={transform} /> : null}
      {/* Still on its way. After a population answer the people have its place. */}
      {shape === undefined && !(people && result) ? (
        <text className="outline-loading" x={w / 2} y={h / 2}>
          Loading…
        </text>
      ) : null}
      {people && !result && drawn ? (
        <>
          <defs>
            <PeoplePattern id={id} />
          </defs>
          <path d={drawn.counted ?? drawn.whole} fill={`url(#${id})`} />
        </>
      ) : null}
      {/* After the answer, a row of people as long as the place's share of the larger population (WM, 9 Dec 2026). */}
      {people && result ? (
        <>
          <defs>
            <clipPath id={id}>
              <rect x={(w - length) / 2} y={0} width={length} height={h} />
            </clipPath>
          </defs>
          <g className="people-row" clipPath={`url(#${id})`}>
            {Array.from({ length: ROW_FIGURES }, (_, i) => (
              <path key={i} d={FIGURE} transform={`translate(${(i * step + (step - 10 * size) / 2).toFixed(2)} ${(h / 2 - 10 * size).toFixed(2)}) scale(${size.toFixed(3)})`} />
            ))}
          </g>
        </>
      ) : null}
    </svg>
  );
};

/** A place's name; a Chinese one is a line of its own under it (styles/quick-pick.css). */
const PlaceName = ({ unit }: { unit: GeoUnitRecord }) => (
  <span className="pair-name">
    {shortEnglishName(unit.name)}
    {unit.nameLocal ? (
      <span lang="zh-Hans" className="cjk">
        {' '}
        {shortChineseName(unit.nameLocal)}
      </span>
    ) : null}
  </span>
);

type PairProps = {
  pair: Pair;
  shapes: PairShape[];
  choice: string | null;
  /** A place's figure ("58,952,704"), and what it counts ("people"). */
  figure: (unit: GeoUnitRecord) => string;
  unitName: string;
};

/** Under an outline once answered: the name, the figure, and ✓ for the bigger place or ✕ for a wrong pick. */
const PlaceAnswer = ({ unit, pair, choice, figure, unitName }: Omit<PairProps, 'shapes'> & { unit: GeoUnitRecord }) => {
  const right = winner(pair).id === unit.id;
  return (
    <span className="pair-text">
      <PlaceName unit={unit} />
      <span className="pair-value">
        <b>{figure(unit)}</b> {unitName}{' '}
        {right || choice === unit.id ? (
          <span className={right ? 'pair-tick' : 'pair-tick wrong'}>
            <span aria-hidden="true">{right ? '✓' : '✕'}</span>
            <span className="sr-only">{right ? 'the correct answer' : 'your pick'}</span>
          </span>
        ) : null}
      </span>
    </span>
  );
};

const resultOf = (pair: Pair, unit: GeoUnitRecord): 'right' | 'other' => (winner(pair).id === unit.id ? 'right' : 'other');
/** A place's part of the larger of the two populations. */
const shareOf = (pair: Pair, unit: GeoUnitRecord): number =>
  metricValue(unit, 'population') / Math.max(1, metricValue(pair.a, 'population'), metricValue(pair.b, 'population'));

type StageProps = PairProps & {
  question: string;
  /** Why this pair took another's place, if it did. */
  note: string | null;
  /** What came of the answer, in words, once there is one. `record`: a new best, so the window is gold. */
  said: { right: boolean; record: boolean; title: string; why: string; next: string } | null;
  firstRef: RefObject<HTMLButtonElement | null>;
  nextRef: RefObject<HTMLButtonElement | null>;
  /** Both must ignore a second press for the same pair. */
  onChoose: (id: string) => void;
  onNext: () => void;
};

export const PairStage = ({ pair, shapes, choice, figure, unitName, question, note, said, firstRef, nextRef, onChoose, onNext }: StageProps) => {
  const [boxRef, box] = useBox();
  const fits = useFits(shapes, box);
  const answered = Boolean(choice);
  /** Answered, and both are here to compare. One that comes later is revealed then. */
  const toScale = answered && shapes.every(Boolean);
  const scale = Math.min(...fits);
  const shrunk = useReveal(toScale, pair);
  const counted = useReveal(answered, pair);
  return (
    <div className="pair-stage">
      <div className="pair" role="group" aria-label={question}>
        {[pair.a, pair.b].map((unit, index) => (
          <button
            key={index}
            type="button"
            ref={index === 0 ? firstRef : undefined}
            className="pair-option"
            {...onPress(() => onChoose(unit.id))}
            aria-disabled={answered}
            aria-keyshortcuts={index === 0 ? '1 ArrowLeft' : '2 ArrowRight'}
          >
            <span className="pair-box" ref={index === 0 ? boxRef : undefined}>
              {box ? (
                <PairOutline
                  shape={shapes[index]}
                  box={box}
                  metric={pair.metric}
                  scale={toScale ? scale : fits[index]}
                  result={answered ? resultOf(pair, unit) : undefined}
                  zoom={toScale ? 1 + (fits[index] / scale - 1) * (1 - shrunk) : 1}
                  row={1 + (shareOf(pair, unit) - 1) * counted}
                />
              ) : null}
            </span>
            {answered ? (
              <PlaceAnswer unit={unit} pair={pair} choice={choice} figure={figure} unitName={unitName} />
            ) : (
              <span className="pair-pick">
                <MetricIcon metric={pair.metric} />
                <PlaceName unit={unit} />
              </span>
            )}
          </button>
        ))}
      </div>
      <AwayNote>{answered ? null : note}</AwayNote>
      {/* Empty, it lies under the names, which are the buttons' own. */}
      <div className={said ? `pair-window ${said.right ? 'right' : 'miss'}${said.record ? ' record' : ''}` : 'pair-window'}>
        {said ? (
          <div className="pair-answer">
            <div className="pair-said">
              <span className={`score-chip mark-disc ${said.right ? 'right' : 'miss'}`} aria-hidden="true">
                {said.right ? '✓' : '✕'}
              </span>
              <p>
                <strong>{said.title}</strong>
                <span>{said.why}</span>
              </p>
            </div>
            <button type="button" className="button primary" ref={nextRef} {...onPress(onNext)}>
              {said.next}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** On the results, where there is room for it (styles/size-off.css): the pair that ended the chain, to scale. */
export const LastPair = ({ caption, ...props }: PairProps & { caption: string }) => {
  const { pair, shapes } = props;
  const [boxRef, box] = useBox();
  const fits = useFits(shapes, box);
  const scale = shapes.every(Boolean) ? Math.min(...fits) : null;
  return (
    <figure className="last-pair">
      <figcaption>{caption}</figcaption>
      <div className="last-pair-sea">
        {[pair.a, pair.b].map((unit, index) => (
          <div key={index} className="last-pair-side">
            <span className="pair-box" ref={index === 0 ? boxRef : undefined}>
              {box ? <PairOutline shape={shapes[index]} box={box} metric={pair.metric} scale={scale ?? fits[index]} result={resultOf(pair, unit)} row={shareOf(pair, unit)} /> : null}
            </span>
            <PlaceAnswer unit={unit} {...props} />
          </div>
        ))}
      </div>
    </figure>
  );
};
