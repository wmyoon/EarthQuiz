// "Level 7 · 120 / 302 XP to level 8", with a bar. Used on every result screen and on Home, where the
// compact form reads "Level 7 · 12,340 XP" (all XP earned; WM, 8 Dec 2026).
import { LevelInfo } from '../engine/levels';
import { formatNumber } from '../lib/strings';

type Props = { info: LevelInfo; gained?: number; levelledUp?: boolean; compact?: boolean; totalXp?: number; /** Where a round's XP came from, in place of what the level still needs (the bar shows that). */ note?: string };

export const LevelProgress = ({ info, gained, levelledUp = false, compact = false, totalXp, note }: Props) => (
  <div className={compact ? 'level-progress compact' : 'level-progress'}>
    <p className="level-line">
      <strong>Level {info.level}</strong>
      {totalXp !== undefined ? <span className="level-xp">· {formatNumber(totalXp)} XP</span> : null}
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
    {compact ? null : (
      <p className={note ? 'level-note xp-from' : 'level-note'}>
        {note ?? `${formatNumber(info.into)} / ${formatNumber(info.needed)} XP to level ${info.level + 1}`}
      </p>
    )}
  </div>
);
