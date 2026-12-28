// The window in the copy of EarthQuiz that has just imported an account (one copy plays, beta/moved.ts): from now on it
// is played here, and the copy it came from will say so. After the welcome's Import (Root) and after Settings' Import
// has moved this device to a file's account (ui/ProgressFile.tsx).
import { importedWords } from '../beta/movedWords';
import { fromHomeScreen } from '../beta/visitRecord';
import { BetaSheet } from './BetaSheet';
import './beta.css';

export const ImportedNote = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const said = importedWords(fromHomeScreen());
  return (
    <BetaSheet open={open} title={said.title} onClose={onClose} noClose>
      {said.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {/* The one button, as wide as the window (the row's own rule for buttons side by side). */}
      <div className="actions-row side-by-side">
        <button type="button" className="button primary" data-autofocus onClick={onClose}>
          {said.button}
        </button>
      </div>
    </BetaSheet>
  );
};
