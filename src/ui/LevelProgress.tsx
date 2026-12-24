// "Level 7 · 120 / 302 XP to level 8", with a bar. Used on every result screen and on Results.
import { LevelInfo } from '../engine/levels';
import { formatNumber } from '../lib/strings';

type Props = { info: LevelInfo; gained?: number; levelledUp?: boolean; /** Where a round's XP came from, in place of what the level still needs (the bar shows that). */ note?: string };

export const LevelProgress = ({ info, gained, levelledUp = false, note }: Props) => (
  <div className="level-progress">
    <p className="level-line">
      <strong>Level {info.level}</strong>
      {gained !== undefined ? <span className="xp-gain"> +{formatNumber(gained)} XP</span> : null}
      {levelledUp ? <span className="badge level-up">Level up!</span> : null}
    </p>
    <div
      className="level-bar"
      role="progressbar"
      aria-label={`Progress to level ${info.level + 1}`}
      aria-valuemin={0}
      aria-valuemax={info.needed}
      aria-valuenow={info.into}
      aria-valuetext={`${formatNumber(info.into)} of ${formatNumber(info.needed)} XP`}
    >
      <span style={{ width: `${Math.round(info.progress * 100)}%` }} />
    </div>
    <p className={note ? 'level-note xp-from' : 'level-note'}>
      {note ?? `${formatNumber(info.into)} / ${formatNumber(info.needed)} XP to level ${info.level + 1}`}
    </p>
  </div>
);
