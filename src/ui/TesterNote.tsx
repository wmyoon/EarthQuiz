// What a tester can send in their own words (WM, 24 Dec 2026): feedback, from Settings, and a mistake in a question,
// from an answer's window after a round. Both only for a tester who has joined on the current text: the screens that
// show them check that, and nothing is sent for anyone else.
import { FormEvent, Ref, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { FEEDBACK_MAX, QUESTION_NOTE_MAX, saysSomething, type GameMode, type Scope } from '../api/contract';
import { APP_VERSION, deviceClass } from '../beta/records';
import { activeBeta } from '../beta/state';
import type { QuizDimension } from '../types';
import { BetaSheet } from './BetaSheet';
import { GoButton } from './SettingRow';
import './beta.css';

/**
 * The box's own limit counts as Safari counts, a whole emoji as one; the server counts as JavaScript does. What is over
 * isn't sent: a request the server refuses would still use up one of the day's.
 */
const tooLong = (most: number): string => `Use at most ${most.toLocaleString('en')} characters.`;

/** One request at a time, with the words to show when it didn't go. Resolves true once the server has it. */
const useSend = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false); // a second press before the button is drawn disabled
  const send = async (go: (key: string) => Promise<unknown>): Promise<boolean> => {
    if (sending.current) return false;
    const beta = activeBeta();
    if (!beta) {
      setError(errorMessage(null));
      return false;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await go(beta.key);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { busy, error, send, refuse: setError, clear: () => setError('') };
};

/**
 * Settings: the row that opens the feedback box, pressed whole, and "Sent." in it afterwards. What was typed stays if
 * the window is closed before sending, or the sending fails.
 */
export const FeedbackRow = () => {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [text, setText] = useState('');
  const { busy, error, send, refuse, clear } = useSend();
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (text.length > FEEDBACK_MAX) return refuse(tooLong(FEEDBACK_MAX));
    if (!(await send((key) => api.feedback(key, { text, device: deviceClass(), appVersion: APP_VERSION })))) return;
    setOpen(false);
    setSent(true);
    setText('');
  };
  return (
    <GoButton
      name="Feedback"
      about="Report a problem, or say what you think of EarthQuiz"
      // Shown in the row; read out by the line under it, which is there before it has anything to say.
      said={
        sent ? (
          <span className="setting-done" aria-hidden="true">
            Sent.
          </span>
        ) : null
      }
      onClick={() => {
        clear();
        setSent(false);
        setOpen(true);
      }}
    >
      <span className="sr-only" role="status">
        {sent ? 'Sent.' : ''}
      </span>
      <BetaSheet open={open} title="Feedback" onClose={() => setOpen(false)}>
        <form className="beta-form note-form" onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span>What works, and what doesn’t?</span>
            {/* Not changed while it's on its way: what was added then would be thrown away with what was sent. */}
            <textarea rows={5} maxLength={FEEDBACK_MAX} value={text} readOnly={busy} onChange={(event) => setText(event.target.value)} data-autofocus />
          </label>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="actions-row side-by-side">
            <button type="submit" className="button primary" disabled={busy || !saysSomething(text)}>
              {busy ? 'Sending…' : 'Send'}
            </button>
            <button type="button" className="button secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </BetaSheet>
    </GoButton>
  );
};

/** The question a mistake is reported in: the game and map it was asked in, the place, and the kind of question. */
export type AskedQuestion = { mode: GameMode; scope: Scope; place: string; asking: QuizDimension };

/**
 * In an answer's window, in place of the answer: what's wrong, which may be left empty, then Send. It takes the window's
 * whole body so that the box and its buttons fit above the keyboard on the smallest phone; the window's title still
 * says which question it is. `boxRef`: the box, for whoever opens the form to put the cursor in.
 */
export const MistakeForm = ({ question, boxRef, onSent, onCancel }: { question: AskedQuestion; boxRef?: Ref<HTMLTextAreaElement>; onSent: () => void; onCancel: () => void }) => {
  const [note, setNote] = useState('');
  const { busy, error, send, refuse } = useSend();
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (note.length > QUESTION_NOTE_MAX) return refuse(tooLong(QUESTION_NOTE_MAX));
    const said = saysSomething(note) ? note.trim() : '';
    if (await send((key) => api.reportQuestion(key, { ...question, ...(said ? { note: said } : {}), device: deviceClass(), appVersion: APP_VERSION }))) onSent();
  };
  return (
    <form className="beta-form note-form mistake-form" onSubmit={(event) => void submit(event)}>
      <label className="field">
        <span>What’s wrong with it?</span>
        <textarea ref={boxRef} rows={3} maxLength={QUESTION_NOTE_MAX} placeholder="You can leave this empty" value={note} readOnly={busy} onChange={(event) => setNote(event.target.value)} />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="actions-row side-by-side">
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? 'Sending…' : 'Send'}
        </button>
        {/* Not while it's on its way: the answer would come back, and then turn to "Sent" by itself. The window's Close still shuts it. */}
        <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
};
