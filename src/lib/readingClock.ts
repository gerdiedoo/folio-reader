import type { ReadingGoal } from '../types';

export function localDay(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

// Compare calendar dates, so a 23- or 25-hour day is still one day.
export function readingDay(goal: ReadingGoal, today: string, previousDay?: string): ReadingGoal {
  const day = goal.counterDay ?? previousDay;
  const last = goal.lastReadDay ?? (goal.minutesReadToday > 0 ? day : undefined);
  const gap = last ? (Date.parse(today) - Date.parse(last)) / 86400000 : Infinity;
  const streakDays = gap === 0 || gap === 1 ? Math.max(1, goal.streakDays) : 0;
  return { ...goal, counterDay: today, lastReadDay: last, streakDays,
    minutesReadToday: day === today ? goal.minutesReadToday : 0 };
}

export function addReadingMinutes(goal: ReadingGoal, today: string, minutes: number): ReadingGoal {
  const current = readingDay(goal, today);
  if (minutes < 1) return current;
  return { ...current, minutesReadToday: current.minutesReadToday + minutes, lastReadDay: today,
    streakDays: current.lastReadDay === today ? current.streakDays : current.streakDays + 1 };
}
