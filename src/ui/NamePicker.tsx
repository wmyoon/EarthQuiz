// The place-name answer (outline questions in Classic and Silhouette), WM 7 Dec 2026: on an iPhone
// the keyboard scrolled the round. Now the answer field is a button that opens a full-height sheet with
// a search box and the list of places; the keyboard only ever appears inside the sheet, which is fixed,
// so the round underneath never moves. Picking a name fills the answer and closes the sheet; the
// round's own Guess / Submit button then sends it, as before.
import { Ref, useId, useMemo, useRef, useState } from 'react';
import { normalizeGuess } from '../lib/strings';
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
  /** The sheet's title. */
  title: string;
  options: PickerOption[];
  value: string;
  onPick: (label: string) => void;
  /** Already-guessed labels: shown, but marked and not pickable. */
  used?: Set<string>;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
};

/** Prefix matches on any word first, then anything containing the text; alphabetical within each. */
export const filterOptions = (options: PickerOption[], query: string): PickerOption[] => {
  const q = normalizeGuess(query);
  if (!q) return options;
  const starts: PickerOption[] = [];
  const contains: PickerOption[] = [];
  for (const option of options) {
    const keys = [option.label, ...option.keys].map(normalizeGuess);
    if (keys.some((k) => k.startsWith(q) || k.split(' ').some((w) => w.startsWith(q)))) starts.push(option);
    else if (keys.some((k) => k.includes(q))) contains.push(option);
  }
  return [...starts, ...contains];
};

const PickerList = ({ options, used, onPick, close }: { options: PickerOption[]; used?: Set<string>; onPick: (label: string) => void; close: () => void }) => {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  return (
    <>
      <label className="field name-picker-search">
        <span className="sr-only">Search places</span>
        <input
          type="search"
          data-autofocus
          value={query}
          placeholder="Search places"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="done"
          aria-controls="name-picker-list"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter picks the only (or first) match, so a keyboard user can type and go.
            if (event.key === 'Enter' && shown.length && !used?.has(shown[0].label)) {
              event.preventDefault();
              onPick(shown[0].label);
              close();
            }
          }}
        />
      </label>
      <p className="meta name-picker-count" aria-live="polite">
        {shown.length === options.length ? `${options.length} places` : shown.length ? `${shown.length} ${shown.length === 1 ? 'match' : 'matches'}` : 'No matches'}
      </p>
      <ul id="name-picker-list" className="name-picker-list" aria-label="Places">
        {shown.map((option) => {
          const taken = used?.has(option.label) ?? false;
          return (
            <li key={option.label}>
              <button
                type="button"
                className="name-picker-option"
                disabled={taken}
                onClick={() => {
                  onPick(option.label);
                  close();
                }}
              >
                {option.label}
                {taken ? <span className="meta"> · guessed</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
};

export const NamePicker = ({ fieldLabel, title, options, value, onPick, used, disabled, describedBy, invalid, buttonRef }: Props) => {
  const wrap = useRef<HTMLDivElement | null>(null);
  const labelId = useId();
  const buttonId = useId();
  return (
    <div className="field name-picker" ref={wrap}>
      <span id={labelId}>{fieldLabel}</span>
      {disabled ? (
        <p className="name-picker-field">{value || '—'}</p>
      ) : (
        <SheetButton
          title={title}
          className={value ? 'name-picker-field' : 'name-picker-field empty'}
          dialogClassName="sheet-full"
          buttonRef={buttonRef}
          buttonProps={{ 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined, id: buttonId, 'aria-labelledby': `${labelId} ${buttonId}` }}
          // iOS can leave the page shifted after its keyboard closes (iOS 26): put it back.
          onClosed={() => window.scrollTo(0, 0)}
          label={
            <>
              <span>{value || 'Tap to choose a place'}</span>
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
              onPick={onPick}
              close={() => {
                close();
                // After a pick, the round's Guess / Submit is next (closing put focus back on the field).
                const submit = wrap.current?.closest('form')?.querySelector<HTMLButtonElement>('button[type="submit"]');
                // Measured first, for Safari: while a stylesheet is loading (another screen's, in the background) it
                // otherwise still counts the page as behind the sheet, and the focus went nowhere: Enter did nothing.
                submit?.getBoundingClientRect();
                submit?.focus({ preventScroll: true });
              }}
            />
          )}
        </SheetButton>
      )}
    </div>
  );
};
