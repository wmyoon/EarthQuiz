// The answer picked from a list: a place's name (Outline, Silhouette) or a capital. The field is a button that opens a
// glass window over the lower half of the round (WM, 15 and 17 Dec 2026), so what's being asked stays in view: the
// question's card ends where the window starts, and its picture gives up the height (shell.css). The window opens
// without the on-screen keyboard, with one row of letters under the names to slide a finger along (LetterRow.tsx). The search box raises it, and the window then takes the room
// left above it, with a small copy of the question (`recap`), as the round is out of sight. Picking a name fills the
// answer and closes the window; the round's own Guess / Submit button then sends it.
//
// Silhouette's window (`roomy`; WM, 24 and 25 Dec 2026) stands over the six boxes and the buttons under the outline
// (`over`), from the top of the boxes to the foot of the screen, so the outline keeps its place and its size while a
// name is chosen. Its names are one to a line, and Search is a word that brings its box.
import { ReactNode, Ref, RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { normalizeGuess } from '../lib/strings';
import { LetterRow } from './LetterRow';
import { SheetButton } from './Sheet';

export type PickerOption = {
  /** Shown in the list and put in the answer. */
  label: string;
  /** Other names that find it in the search (aliases, short names, the Chinese name). */
  keys: string[];
};

type Props = {
  /** The visible field label ("Your guess", "Country or territory"). */
  fieldLabel: string;
  /** The window's title, for screen readers: the question itself is on show. */
  title: string;
  /** What's listed. */
  what?: 'places' | 'cities';
  /** What's being asked, small, for when the keyboard hides the round. */
  recap?: ReactNode;
  /** A hint already paid for: in the window, so it's there while choosing. */
  hint?: string;
  options: PickerOption[];
  value: string;
  onPick: (label: string) => void;
  /** Already-guessed labels: shown, but marked and not pickable. */
  used?: Set<string>;
  describedBy?: string;
  invalid?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Silhouette: Search is a word until it is tapped, so the names have its room. */
  roomy?: boolean;
  /** Silhouette: what the window stands over while it is open (the six boxes), from its top down and as wide as it is. */
  over?: RefObject<HTMLElement | null>;
  /** What the field says with nothing picked. */
  emptyLabel?: string;
  /** The button a pick leads to, when the field isn't in its form. */
  submit?: RefObject<HTMLButtonElement | null>;
};

/** The name itself first, then names that start this way, then a word or another name that does, then anything with the
 * text in it; alphabetical within each. */
export const filterOptions = (options: PickerOption[], query: string): PickerOption[] => {
  const q = normalizeGuess(query);
  if (!q) return options;
  const ranks: PickerOption[][] = [[], [], [], []];
  for (const option of options) {
    const keys = [option.label, ...option.keys].map(normalizeGuess);
    if (keys.includes(q)) ranks[0].push(option);
    else if (keys[0].startsWith(q)) ranks[1].push(option);
    else if (keys.some((k) => k.startsWith(q) || k.split(' ').some((w) => w.startsWith(q)))) ranks[2].push(option);
    else if (keys.some((k) => k.includes(q))) ranks[3].push(option);
  }
  return ranks.flat();
};

/** The letter a name is listed under: "Ōsaka" under O. */
const letterOf = (label: string): string => label.normalize('NFD')[0].toUpperCase();

/** A mouse means a real keyboard: the search is ready at once. A touch screen's keyboard waits to be asked for. */
const hasMouse = (): boolean => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

type ListProps = Pick<Props, 'options' | 'used' | 'onPick' | 'recap' | 'hint' | 'roomy' | 'over'> & { what: 'places' | 'cities' };

/** How far the window's edge is outside what it stands over, in px: the boxes' own edges are under it. */
const OVER_EDGE = 4;

const PickerList = ({ options, used, onPick, what, recap, hint, roomy, over }: ListProps) => {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  const letters = useMemo(() => [...new Set(options.map((option) => letterOf(option.label)))], [options]);
  const [at, setAt] = useState(letters[0]);
  const list = useRef<HTMLUListElement | null>(null);
  /** A timer, while the list is on its way to a letter. */
  const jumping = useRef(0);
  useEffect(() => () => window.clearTimeout(jumping.current), []);
  const [mouse] = useState(hasMouse);
  // The roomy window's search box comes when Search is tapped: the names have its room until then. A mouse means a
  // keyboard to type on, so there it is ready, as in the other windows.
  const [searching, setSearching] = useState(mouse);
  const search = useRef<HTMLInputElement | null>(null);
  const slim = Boolean(roomy) && !searching;
  // Where the window stands (WM, 25 Dec 2026): over `over`, from its top to the foot of the screen and as wide as it
  // is, so nothing above it has to move. Measured before the window is shown (this runs inside the tap that opens
  // it), and again when the screen changes shape. The style sheet uses it only while no keyboard is up (shell.css).
  useLayoutEffect(() => {
    const dialog = list.current?.closest('dialog');
    const covered = over?.current;
    if (!dialog || !covered) return undefined;
    const place = (): void => {
      const box = covered.getBoundingClientRect();
      if (!box.width || !box.height) return; // not on show: the window keeps the place its style sheet gives it
      dialog.style.setProperty('--over-top', `${Math.max(0, box.top - OVER_EDGE)}px`);
      dialog.style.setProperty('--over-left', `${box.left - OVER_EDGE}px`);
      dialog.style.setProperty('--over-width', `${box.width + 2 * OVER_EDGE}px`);
      dialog.dataset.over = '';
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [over]);
  // A search starts at the top of what it found, wherever the list had been scrolled to.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    setAt(letters[0]);
  }, [query, letters]);
  const rows = (el: HTMLUListElement): HTMLElement[] => [...el.children] as HTMLElement[];
  /** The list is still on its way: it has moved, or been sent, within the last moment. */
  const hold = (): void => {
    window.clearTimeout(jumping.current);
    jumping.current = window.setTimeout(() => {
      jumping.current = 0;
    }, 150);
  };
  /** A hand on the list takes it over at once. */
  const letGo = (): void => {
    window.clearTimeout(jumping.current);
    jumping.current = 0;
  };
  // The list scrolls to the letter, so it is seen to go there (WM, 24 Dec 2026). Reduce Motion: it is there at once.
  const jump = (letter: string): void => {
    setAt(letter);
    const el = list.current;
    if (!el) return;
    const top = Math.min(rows(el)[shown.findIndex((option) => letterOf(option.label) === letter)].offsetTop, el.scrollHeight - el.clientHeight);
    if (Math.abs(top - el.scrollTop) < 1) return;
    hold();
    el.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  /** Scrolled by hand, the list marks the letter it's at. A jump has marked its own: the names it passes on the way aren't
   * where it is going, and the last few can't reach the top. */
  const follow = (): void => {
    const el = list.current;
    if (jumping.current) return hold();
    if (query || !el) return;
    const first = rows(el).findIndex((row) => row.offsetTop + row.offsetHeight > el.scrollTop + 4);
    if (first >= 0) setAt(letterOf(shown[first].label));
  };
  return (
    <>
      {recap ? <div className="pick-recap">{recap}</div> : null}
      {hint ? <p className="pick-hint">Hint: {hint}</p> : null}
      {slim ? (
        <button
          type="button"
          className="pick-search-open"
          onClick={() => {
            // Inside the tap, so iOS raises the keyboard.
            flushSync(() => setSearching(true));
            search.current?.focus();
          }}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="m13 13 5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          Search
        </button>
      ) : (
      <label className="field name-picker-search">
        <span className="sr-only">Search {what}</span>
        <input
          type="search"
          ref={search}
          data-autofocus={mouse || undefined}
          value={query}
          placeholder={`Search ${options.length} ${what}`}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="done"
          aria-controls="name-picker-list"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            // Enter picks the only (or first) match, so a keyboard user can type and go. It never sends the round's form.
            event.preventDefault();
            if (query.trim() && shown.length && !used?.has(shown[0].label)) onPick(shown[0].label);
          }}
        />
      </label>
      )}
      {query ? null : <LetterRow letters={letters} at={at} onJump={jump} />}
      <p className="sr-only" aria-live="polite">
        {shown.length === options.length ? `${options.length} ${what}` : `${shown.length} ${shown.length === 1 ? 'match' : 'matches'}`}
      </p>
      <ul
        id="name-picker-list"
        ref={list}
        // On a touch screen the window opens on its list, not its search box: that would raise the keyboard.
        data-autofocus={mouse ? undefined : true}
        tabIndex={-1}
        className="name-picker-list"
        aria-label={what === 'cities' ? 'Cities' : 'Places'}
        onScroll={follow}
        onPointerDown={letGo}
        onTouchStart={letGo}
        onWheel={letGo}
      >
        {shown.map((option) => {
          const taken = used?.has(option.label) ?? false;
          return (
            <li key={option.label}>
              <button type="button" className="name-picker-option" disabled={taken} onClick={() => onPick(option.label)}>
                {option.label}
                {taken ? <span className="meta"> · guessed</span> : null}
              </button>
            </li>
          );
        })}
        {shown.length ? null : <li className="meta pick-none">No matches</li>}
      </ul>
    </>
  );
};

export const NamePicker = ({ fieldLabel, title, what = 'places', recap, hint, options, value, onPick, used, describedBy, invalid, buttonRef, roomy, over, emptyLabel, submit }: Props) => {
  const wrap = useRef<HTMLDivElement | null>(null);
  const labelId = useId();
  const buttonId = useId();
  return (
    <div className="field name-picker" ref={wrap}>
      <span id={labelId}>{fieldLabel}</span>
      <SheetButton
        title={title}
        className={value ? 'name-picker-field' : 'name-picker-field empty'}
        dialogClassName={roomy ? 'pick-window roomy' : 'pick-window'}
        buttonRef={buttonRef}
        buttonProps={{ 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined, id: buttonId, 'aria-labelledby': `${labelId} ${buttonId}` }}
        // iOS can leave the page shifted after its keyboard closes (iOS 26): put it back.
        onClosed={() => window.scrollTo(0, 0)}
        label={
          <>
            <span>{value || emptyLabel || `Tap to choose a ${what === 'cities' ? 'city' : 'place'}`}</span>
            <span aria-hidden="true" className="name-picker-chevron">
              ▾
            </span>
          </>
        }
      >
        {(close) => (
          <PickerList
            options={options}
            used={used}
            what={what}
            roomy={roomy}
            over={over}
            recap={recap}
            hint={hint}
            onPick={(label) => {
              onPick(label);
              close();
              // After a pick, the round's Guess / Submit is next (closing put focus back on the field).
              const next = submit?.current ?? wrap.current?.closest('form')?.querySelector<HTMLButtonElement>('button[type="submit"]');
              // Measured first, for Safari: while a stylesheet is loading (another screen's, in the background) it
              // otherwise still counts the page as behind the sheet, and the focus went nowhere: Enter did nothing.
              next?.getBoundingClientRect();
              next?.focus({ preventScroll: true });
            }}
          />
        )}
      </SheetButton>
    </div>
  );
};
