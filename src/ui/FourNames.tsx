// Four names to pick one from: Quick Pick's places and Capital Flight's capitals (WM, 23 Dec 2026). One panel in four parts,
// each name in the middle of its own and all of them one size. Two by two on a phone, one row where there is room.
// A name may be in Chinese alone (Quick Pick in 中国: WM, 26 Dec 2026): its characters then fill its part of the panel.
import { RefObject } from 'react';
import { onPress } from './press';

type Props = {
  label: string;
  /** A name, a name with its Chinese under it, or the Chinese alone. */
  options: { id: string; name?: string; chinese?: string }[];
  /** The first name, which takes the focus when a question appears. */
  firstRef: RefObject<HTMLButtonElement | null>;
  /** Not yet: the names are hidden and none can be picked (Quick Pick, before its clock runs). */
  waiting?: boolean;
  /** Must ignore a second press for the same question. */
  onPick: (id: string) => void;
};

export const FourNames = ({ label, options, firstRef, waiting = false, onPick }: Props) => (
  <div className="choice-options" role="group" aria-label={label}>
    {options.map(({ id, name, chinese }, i) => (
      <button
        key={id}
        type="button"
        ref={i === 0 ? firstRef : undefined}
        className={`choice-option${!name && chinese ? ' chinese-alone' : ''}${waiting ? ' waiting' : ''}`}
        {...onPress(() => onPick(id))}
        aria-disabled={waiting}
        aria-keyshortcuts={String(i + 1)}
      >
        <span className="choice-key" aria-hidden="true">
          {i + 1}
        </span>
        <span>
          {name}
          {chinese ? (
            <span lang="zh-Hans" className="cjk">
              {name ? ' ' : ''}
              {chinese}
            </span>
          ) : null}
        </span>
      </button>
    ))}
  </div>
);
