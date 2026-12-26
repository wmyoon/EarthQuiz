import type { ReactNode } from 'react';

/** A row of buttons, one pressed: the site's own switch (shell.css). */
export const Segmented = <T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Array<[T, ReactNode]>;
  onChange: (value: T) => void;
  className?: string;
}) => (
  <div className={className ? `seg ${className}` : 'seg'} role="group" aria-label={label}>
    {options.map(([id, text]) => (
      <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
        {text}
      </button>
    ))}
  </div>
);
