// A game's difficulties, chosen in the window before a round and in the list a game's row opens on Games (all but Free
// Practice, Review and Size Off). Every one is on show at once, each with one line on what it asks, so a new player can
// compare them without trying each (WM, 26 Dec 2026); the first is where a new player starts. Over them, the one word
// "Difficulty" in every game (WM, 28 Dec 2026; each game asked its own question until then). It is the app's own
// switch (ui/Segmented; WM, 23 Dec 2026) with its choices one under another, which gives each the room for its line.
// Nothing moves when the choice changes, and each line is kept to one line at every width (e2e/start.spec.ts). One may
// stand without a line (Capital Flight's Normal: WM, 26 Dec 2026); its row is as tall as the others.
// A difficulty's button holds its name and no more, so that is what it is called by a screen reader and by voice
// control; its line is beside it, as its description, and the row round both is the button's to press.
import { useId } from 'react';
import { DIFFICULTY } from '../engine/difficulty';

const HAN = /(\p{Script=Han}+)/u;

type Props<T extends string> = {
  value: T;
  /** Each difficulty: its name, and what it asks, if it says. The line's Chinese is marked as Chinese here. */
  options: Array<[T, string, string?]>;
  onChange: (value: T) => void;
  /** The list alone, under a window whose own title says "Difficulty" (Games). */
  untitled?: boolean;
};

export const LevelChoice = <T extends string>({ value, options, onChange, untitled = false }: Props<T>) => {
  const id = useId();
  return (
    <section className="intro-setup">
      {untitled ? null : (
        <h3 className="results-label" id={`${id}-label`}>
          {DIFFICULTY}
        </h3>
      )}
      <div className="level-list" role="group" aria-labelledby={untitled ? undefined : `${id}-label`} aria-label={untitled ? DIFFICULTY : undefined}>
        {options.map(([option, name, line]) => (
          // The button says the difficulty's name, and is described by its line; a press anywhere on the row is the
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
