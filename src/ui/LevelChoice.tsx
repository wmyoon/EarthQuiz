// A game's levels, chosen in the window before a round (Pinpoint, Quick Pick, Characters, Silhouette). Every level is on
// show at once, each with one line on what it asks, so a new player can compare them without trying each (WM, 26 Dec
// 2026); the first is where a new player starts. It is the app's own switch (ui/Segmented; WM, 23 Dec 2026) with its
// choices one under another, which gives each the room for its line. Nothing moves when the choice changes, and each
// line is kept to one line at every width (e2e/start.spec.ts). A level may stand without a line (Capital Flight's
// Normal: WM, 26 Dec 2026); its row is as tall as the others.
// A level's button holds its name and no more, so that is what it is called by a screen reader and by voice control;
// its line is beside it, as its description, and the row round both is the button's to press.
import { useId } from 'react';

const HAN = /(\p{Script=Han}+)/u;

type Props<T extends string> = {
  /** What is chosen, asked of the player: "Which countries?". */
  label: string;
  value: T;
  /** Each level: its name, and what it asks, if it says. The line's Chinese is marked as Chinese here. */
  options: Array<[T, string, string?]>;
  onChange: (value: T) => void;
};

export const LevelChoice = <T extends string>({ label, value, options, onChange }: Props<T>) => {
  const id = useId();
  return (
    <section className="intro-setup">
      <h3 className="results-label" id={`${id}-label`}>
        {label}
      </h3>
      <div className="level-list" role="group" aria-labelledby={`${id}-label`}>
        {options.map(([option, name, line]) => (
          // The button says the level's name, and is described by its line; a press anywhere on the row is the
          // button's (.level-row in ui/shell.css), so the line is no smaller a target than the name.
          <div key={option} className="level-row">
            <button type="button" className="level-name" aria-pressed={option === value} aria-describedby={line ? `${id}-${option}` : undefined} onClick={() => onChange(option)}>
              {name}
            </button>
            {line ? (
              <span className="level-asks" id={`${id}-${option}`}>
                {line.split(HAN).map((part, index) =>
                  HAN.test(part) ? (
                    <span key={index} lang="zh-Hans" className="cjk">
                      {part}
                    </span>
                  ) : (
                    part
                  ),
                )}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
};
