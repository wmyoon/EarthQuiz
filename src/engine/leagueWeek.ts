// A league's week (WM, 22 Dec 2026): each player's best six days of the seven count, in marks. A seventh day can only
// help, so there is never a reason to sit one out, and one missed day costs nothing. World and 中国 each have a week.

/** A day's Daily in a league: its marks out of 50, and its exact score, which settles days with the same marks. */
export type DayScore = { marks: number; exact: number };

export const DAYS_IN_WEEK = 7;
export const DAYS_COUNTED = 6;

/**
 * Which day falls away: the lowest, once all seven are played (the later of two that are level). Null before that:
 * six days or fewer all count. `days`: Monday to Sunday, null for one not played.
 */
export const droppedDay = (days: ReadonlyArray<DayScore | null>): number | null => {
  const played = days.flatMap((day, at) => (day ? [{ ...day, at }] : []));
  if (played.length <= DAYS_COUNTED) return null;
  return played.reduce((low, day) => (day.marks < low.marks || (day.marks === low.marks && day.exact <= low.exact) ? day : low)).at;
};

/** The week added up, without the day that falls away. */
export const weekOf = (days: ReadonlyArray<DayScore | null>): DayScore & { dropped: number | null } => {
  const dropped = droppedDay(days);
  const counted = days.filter((day, at): day is DayScore => day !== null && at !== dropped);
  return { marks: counted.reduce((sum, day) => sum + day.marks, 0), exact: counted.reduce((sum, day) => sum + day.exact, 0), dropped };
};
