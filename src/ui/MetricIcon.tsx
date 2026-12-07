// Bigger or Smaller: a picture of what is being compared, people or area, because "more people" and
// "larger area" are easy to misread at a glance (WM, 7 Dec 2026). Decorative: the words say it too.
import { FIGURE, PEOPLE_COLOURS } from './people';

type Props = { metric: 'population' | 'area'; className?: string };

export const MetricIcon = ({ metric, className }: Props) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={`metric-icon ${metric}${className ? ` ${className}` : ''}`}>
    {metric === 'population' ? (
      <>
        {/* Three people, in the colours of the population fill. */}
        {[0, 1, 2].map((i) => (
          <path key={i} d={FIGURE} transform={`translate(${0.4 + i * 7.8} ${i === 1 ? 2 : 4}) scale(0.86)`} fill={PEOPLE_COLOURS[i]} />
        ))}
      </>
    ) : (
      <>
        {/* A shaded field with its width and height marked. */}
        <rect x="6" y="2.5" width="15.5" height="15.5" rx="1" className="metric-field" />
        <path d="M6 21.5h15.5M6 20v3M21.5 20v3M2.5 2.5V18M1 2.5h3M1 18h3" className="metric-measure" />
      </>
    )}
  </svg>
);
