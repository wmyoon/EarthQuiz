// Every stamp of a map in one row, the newest first, that scrolls sideways and only sideways (WM, 28 Dec 2026): on Results
// and on the Passport. The last one in view is cut off, on every phone's width, to say that the row goes on. How large a
// stamp is comes from the page's own style sheet (--stamp).
import { Postmark, tiltOf } from './Postmark';

export const StampRow = ({ stamps, className = '' }: { stamps: ReadonlyArray<{ id: string; name: string; day: string }>; className?: string }) => (
  <div className={`stamp-row ${className}`.trim()} role="group" aria-label="Stamps, newest first" tabIndex={0}>
    <ul>
      {stamps.map((s, i) => (
        <li key={s.id}>
          <Postmark name={s.name} day={s.day} tilt={tiltOf(i)} />
        </li>
      ))}
    </ul>
  </div>
);
