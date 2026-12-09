import { GoalUnit, type GoalDto } from '../api/generated/librarius';
import { activeLanguage } from '../i18n/languages';

/**
 * The arithmetic behind the annual reading goal.
 *
 * <p>Kept out of the components, and pure: the pace a screen tells the user to hold is the
 * one figure they act on, and a frozen date is the only way to lock it down.
 */

/** The units a goal can be expressed in, as the API spells them. */
export type Unit = (typeof GoalUnit)[keyof typeof GoalUnit];

/**
 * The units offered to the user. {@link GoalUnit.VOLUMES} stays out of this list on
 * purpose: it counts identically to {@link GoalUnit.BOOKS} today, so it added a choice
 * without adding a distinction. The enum value itself is kept on the API for the goals
 * already stored with it — {@link toUnit} folds them back onto books below.
 */
const UNITS: Unit[] = [GoalUnit.BOOKS, GoalUnit.PAGES];

/**
 * Reads the unit off a payload where it is typed as a bare string. A goal stored as
 * {@code VOLUMES} before the unit was retired reads as {@code BOOKS}, the same as any
 * other value this build does not offer.
 */
export function toUnit(value: string | undefined): Unit {
  return UNITS.find((unit) => unit === value) ?? GoalUnit.BOOKS;
}

export interface GoalPace {
  /** What is left to read, never negative. */
  remaining: number;
  /** Days still available, today included — 1 on 31 December. */
  daysLeft: number;
  /**
   * The remaining work spread over the days left, **rounded up**: a pace rounded down is
   * a pace that misses the goal, and the last week of the year asks for everything that is
   * left rather than for a fraction of it. Zero once the target is met.
   */
  perDay: number;
  perWeek: number;
  perMonth: number;
  /** Share of the target already reached, 0 to 100. */
  percent: number;
  /** Where a steady reader would stand today. */
  expected: number;
  /** At or past that mark. */
  onTrack: boolean;
  /** Target met — there is no pace left to hold. */
  reached: boolean;
}

/** Days in a calendar year, leap years included. */
export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

/** Rank of a day inside its year: 1 on 1 January. */
export function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day.getTime() - start.getTime()) / 86_400_000) + 1;
}

/**
 * Where the user stands against their target, and what it takes to still meet it.
 *
 * <p>The remaining work is spread over the days that are actually left, today included:
 * dividing by what is left of the year rather than by the whole of it is what makes the
 * figure move as the year goes by, and what makes falling behind visible.
 *
 * @param current what has been read so far this year, in the unit of the goal
 * @param target  the goal itself
 * @param today   the day the pace is computed for
 */
export function goalPace(current: number, target: number, today: Date): GoalPace {
  const total = daysInYear(today.getFullYear());
  const elapsed = Math.min(dayOfYear(today), total);
  const daysLeft = total - elapsed + 1;
  const remaining = Math.max(0, target - current);
  const expected = (target * elapsed) / total;

  // Each figure is rounded up on its own window rather than derived from the daily one:
  // rounding the day up first and multiplying would turn "1 book a month" into seven. The
  // window never outlasts the year — on 29 December a week is three days, and asking for
  // "14 a week" when two titles are left would be arithmetic nobody can act on.
  const over = (days: number) =>
    remaining === 0 ? 0 : Math.ceil((remaining * Math.min(days, daysLeft)) / daysLeft);

  return {
    remaining,
    daysLeft,
    perDay: over(1),
    perWeek: over(7),
    perMonth: over(total / 12),
    percent: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0,
    expected,
    onTrack: current >= expected,
    reached: target > 0 && current >= target,
  };
}

export type PacePeriod = 'day' | 'week' | 'month';

/**
 * The pace figure that reads best for a unit. Pages are a daily habit — "30 pages a day" is
 * something one can hold. Books are a monthly one: rounded up, a daily book target reads
 * "1 a day" for any goal at all, which is both false and useless. Once less than a month is
 * left (#778), « par mois » no longer counts the time there is: books go by the week, then
 * by the day in the last week.
 */
export function paceForUnit(pace: GoalPace, unit: Unit): { value: number; per: PacePeriod } {
  if (unit === GoalUnit.PAGES || pace.daysLeft <= 7) return { value: pace.perDay, per: 'day' };
  if (pace.daysLeft <= 31) return { value: pace.perWeek, per: 'week' };
  return { value: pace.perMonth, per: 'month' };
}

/** The kinds a goal can be set for (#393), in the order the screens offer them. */
export const GOAL_KINDS = ['BOOK', 'MANGA', 'COMIC'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

/** The goal set for a given year and kind, if there is one; a goal stored without a kind is a book goal. */
export function goalForYear(
  goals: GoalDto[] | undefined,
  year: number,
  kind: GoalKind = 'BOOK',
): GoalDto | undefined {
  return goals?.find((goal) => goal.year === year && (goal.kind ?? 'BOOK') === kind);
}

/**
 * The most recent goal from a year already over.
 *
 * <p>What the 1 January rollover offers to carry over: the year changes on its own, the
 * goal does not, and a user who set one last year should not have to type it again.
 */
export function lastGoalBefore(goals: GoalDto[] | undefined, year: number): GoalDto | undefined {
  return (goals ?? [])
    .filter((goal) => (goal.year ?? 0) < year && (goal.targetCount ?? 0) > 0)
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))[0];
}

/**
 * A pace as it is shown. Whole by construction — {@link goalPace} rounds up — so this only
 * groups the thousands a demanding page target reaches.
 */
export function formatPace(value: number): string {
  return value.toLocaleString(activeLanguage(), { maximumFractionDigits: 0 });
}

/** The most a year's goal can ask for (#778), the same bounds as the API's: a typo beyond. */
export const GOAL_MAX: Record<Unit, number> = { BOOKS: 2_000, VOLUMES: 2_000, PAGES: 500_000 };
