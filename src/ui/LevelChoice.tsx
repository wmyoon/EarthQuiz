// What a round asks, chosen in the window before it (WM, 23 Dec 2026: Pinpoint, Quick Pick, Characters, Silhouette): a small
// heading, the app's own switch as wide as Play, and one line on what the choice holds. The line is kept to one line at
// every width, so the window and its Play button stay where they are when the choice changes (e2e/start.spec.ts).
import { Segmented } from './Segmented';

const HAN = /(\p{Script=Han}+)/u;

type Props<T extends string> = {
  /** What is chosen: "Countries" or "Names". */
  label: string;
  value: T;
  options: Array<[T, string]>;
  /** What the choice holds. Its Chinese is marked as Chinese here. */
  says: string;
  onChange: (value: T) => void;
};

export const LevelChoice = <T extends string>({ label, value, options, says, onChange }: Props<T>) => (
  <section className="intro-setup">
    <h3 className="results-label">{label}</h3>
    <Segmented label={label} value={value} options={options} onChange={onChange} />
    <p className="setup-help" aria-live="polite">
      {says.split(HAN).map((part, index) =>
        HAN.test(part) ? (
          <span key={index} lang="zh-Hans" className="cjk">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  </section>
);
