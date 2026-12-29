// A league's week (WM, 22 Dec 2026): each player's best six days of the seven count, in marks. A seventh day can only
// help, so there is never a reason to sit one out, and one missed day costs nothing. World and 中国 each have a week.

/**
 * A day's Daily in a league: its marks out of 50, its exact score, which settles days with the same marks, and the time
 * its answers took, in tenths of a second, which settles days level on both.
 */
export type DayScore = { marks: number; exact: number; tenths?: number | null };

export const DAYS_IN_WEEK = 7;
export const DAYS_COUNTED = 6;

/**
 * Which day falls away: the lowest, once all seven are played. Of days level on marks and exact score (seven perfect
 * ones, say) it is the slowest, so a quick seventh day helps too (WM, 29 Dec 2026), then the later. Null before that:
 * six days or fewer all count. `days`: Monday to Sunday, null for one not played.
 */
export const droppedDay = (days: ReadonlyArray<DayScore | null>): number | null => {
  const played = days.flatMap((day, at) => (day ? [{ ...day, at }] : []));
  if (played.length <= DAYS_COUNTED) return null;
  const time = (day: DayScore): number => day.tenths ?? Infinity;
  const lower = (day: DayScore, low: DayScore): boolean =>
    day.marks !== low.marks ? day.marks < low.marks : day.exact !== low.exact ? day.exact < low.exact : time(day) >= time(low);
  return played.reduce((low, day) => (lower(day, low) ? day : low)).at;
};

/** The week added up, without the day that falls away. */
export const weekOf = (days: ReadonlyArray<DayScore | null>): DayScore & { dropped: number | null } => {
  const dropped = droppedDay(days);
  const counted = days.filter((day, at): day is DayScore => day !== null && at !== dropped);
  return { marks: counted.reduce((sum, day) => sum + day.marks, 0), exact: counted.reduce((sum, day) => sum + day.exact, 0), dropped };
};
