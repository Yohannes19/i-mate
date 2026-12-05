import { addDays, type ISODate } from "@/core/dates";
import type { JournalEntry } from "@/core/db";
import { lastDays } from "../habits/stats";

/** For each of the last `count` days (oldest first): that day's mood, or null. */
export function moodSeries(entries: readonly JournalEntry[], today: ISODate, count: number) {
  const byDate = new Map(entries.map((e) => [e.date, e.mood]));
  return lastDays(today, count).map((date) => ({ date, mood: byDate.get(date) ?? null }));
}

/** Average mood over the last `days` days that have an entry; null if none. */
export function averageMood(entries: readonly JournalEntry[], today: ISODate, days: number): number | null {
  const moods = moodSeries(entries, today, days).flatMap((d) => (d.mood === null ? [] : [d.mood]));
  if (moods.length === 0) return null;
  return Math.round((moods.reduce((a, b) => a + b, 0) / moods.length) * 10) / 10;
}

/** Days in a row with an entry, counting back from today (or yesterday, if today
 * isn't written yet, so the streak survives until the day is over). */
export function writingStreak(entries: readonly JournalEntry[], today: ISODate): number {
  const dates = new Set(entries.map((e) => e.date));
  let day = dates.has(today) ? today : addDays(today, -1);
  let count = 0;
  while (dates.has(day)) {
    count++;
    day = addDays(day, -1);
  }
  return count;
}
