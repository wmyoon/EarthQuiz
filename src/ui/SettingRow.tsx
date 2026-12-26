// Settings' rows (screens/settings.css). A row is its name and what it's about, with one thing on its right: a switch
// or a choice that changes at once, a button that does something, or an arrow where the whole row opens something.
import type { MouseEventHandler, ReactNode } from 'react';

/** A row with a control on its right: `children`. `about`: the lines under its name. */
export const Setting = ({ name, about, children }: { name: string; about?: ReactNode; children?: ReactNode }) => (
  <div className="setting">
    <div className="setting-text">
      <strong>{name}</strong>
      {about}
    </div>
    {children}
  </div>
);

/** The arrow at the end of a row that is pressed whole. */
export const GoArrow = () => (
  <svg className="go-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M9 4l8 8-8 8" />
  </svg>
);

/** What a row pressed whole says: its name, one line about it, and anything it has just answered. */
export const GoText = ({ name, about, children }: { name: string; about?: string; children?: ReactNode }) => (
  <span className="setting-text">
    <strong>{name}</strong>
    {about ? <span className="meta">{about}</span> : null}
    {children}
  </span>
);

/** A row pressed whole that opens a window. `children`: the window, and anything else that stands outside the button. */
export const GoButton = ({ name, about, said, onClick, children }: { name: string; about?: string; said?: ReactNode; onClick: () => void; children?: ReactNode }) => (
  <div className="setting is-go">
    <button type="button" className="go-hit" aria-haspopup="dialog" onClick={onClick}>
      <GoText name={name} about={about}>
        {said}
      </GoText>
      <GoArrow />
    </button>
    {children}
  </div>
);

/** A row pressed whole that opens a page. */
export const GoLink = ({ name, about, said, href, onClick }: { name: string; about?: string; said?: ReactNode; href: string; onClick?: MouseEventHandler<HTMLAnchorElement> }) => (
  <div className="setting is-go">
    <a className="go-hit" href={href} onClick={onClick}>
      <GoText name={name} about={about}>
        {said}
      </GoText>
      <GoArrow />
    </a>
  </div>
);
