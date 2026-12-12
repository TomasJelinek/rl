/**
 * Game time. One game minute is one real second at 1x, and the simulation
 * runs 20 ticks per real second at 1x, so a game minute is 20 ticks.
 *
 * The game starts on Monday, Spring, Year 1 at 06:00. A season is one week
 * and a year is four seasons (28 days).
 */
export const TICKS_PER_REAL_SECOND = 20;
export const TICKS_PER_GAME_MINUTE = 20;
export const MINUTES_PER_DAY = 24 * 60;
export const TICKS_PER_GAME_HOUR = TICKS_PER_GAME_MINUTE * 60;
export const TICKS_PER_DAY = TICKS_PER_GAME_MINUTE * MINUTES_PER_DAY;
export const DAYS_PER_WEEK = 7;
export const DAYS_PER_SEASON = 7;
export const SEASONS_PER_YEAR = 4;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS_PER_YEAR;
export const START_MINUTE_OF_DAY = 6 * 60;

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;

export type Weekday = (typeof WEEKDAYS)[number];
export type Season = (typeof SEASONS)[number];

export interface GameDate {
  /** Running day count, starting at 1. */
  day: number;
  weekday: Weekday;
  weekdayIndex: number;
  isWeekend: boolean;
  season: Season;
  seasonIndex: number;
  /** Starting at 1. */
  year: number;
  hour: number;
  minute: number;
  minuteOfDay: number;
}

export function dateAtTick(tick: number): GameDate {
  const totalMinutes = START_MINUTE_OF_DAY + Math.floor(tick / TICKS_PER_GAME_MINUTE);
  const dayIndex = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes - dayIndex * MINUTES_PER_DAY;
  const weekdayIndex = dayIndex % DAYS_PER_WEEK;
  const seasonIndex = Math.floor(dayIndex / DAYS_PER_SEASON) % SEASONS_PER_YEAR;
  return {
    day: dayIndex + 1,
    weekday: WEEKDAYS[weekdayIndex]!,
    weekdayIndex,
    isWeekend: weekdayIndex >= 5,
    season: SEASONS[seasonIndex]!,
    seasonIndex,
    year: Math.floor(dayIndex / DAYS_PER_YEAR) + 1,
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
    minuteOfDay,
  };
}

export function formatClock(date: GameDate): string {
  const hh = String(date.hour).padStart(2, '0');
  const mm = String(date.minute).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** "Monday · Spring · Year 1 · 06:00 · Day 1" */
export function formatDate(date: GameDate): string {
  return `${date.weekday} · ${date.season} · Year ${date.year} · ${formatClock(date)} · Day ${date.day}`;
}
