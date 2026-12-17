// The speaker beside a game's title, from its start screen to its summary (one setting, kept on this device, and in
// Settings too). A toggle button, so screen readers hear "Sound, on / off" (aria-pressed).
import { setSoundOn, useSoundOn } from './sound';

export const SoundToggle = () => {
  const on = useSoundOn();
  return (
    <button
      type="button"
      className="sound-toggle"
      aria-pressed={on}
      aria-label="Sound"
      title={on ? 'Sound on' : 'Sound off'}
      onClick={() => setSoundOn(!on)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path className="sound-speaker" d="M4 9h4l5-4v14l-5-4H4Z" />
        {on ? (
          <path className="sound-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
        ) : (
          <path className="sound-waves" d="m16 9.5 5 5m0-5-5 5" />
        )}
      </svg>
    </button>
  );
};
