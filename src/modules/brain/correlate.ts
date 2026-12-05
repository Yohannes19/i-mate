import { addDays, type ISODate } from "@/core/dates";
import { db as defaultDb, type JournalEntry, type PersonalOSDB } from "@/core/db";

/** The part of the Brain that CONNECTS modules: it looks across their data for
 * patterns no single module can see, such as "your mood is higher on days you work
 * out". This is plain arithmetic, not machine learning, and says so. */

export interface MoodComparison {
  with: number;
  without: number;
  withDays: number;
  withoutDays: number;
}

const average = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;

/** Average mood on days in `activeDays` against all other days that have a journal entry,
 * over the last `windowDays` days. Null unless both groups have at least `minDays` days:
 * two or three days prove nothing. */
export function compareMood(
  entries: readonly JournalEntry[],
  activeDays: ReadonlySet<ISODate>,
  today: ISODate,
  windowDays = 60,
  minDays = 3,
): MoodComparison | null {
  const from = addDays(today, -(windowDays - 1));
  const inWindow = entries.filter((e) => e.date >= from && e.date <= today);
  const a = inWindow.filter((e) => activeDays.has(e.date));
  const b = inWindow.filter((e) => !activeDays.has(e.date));
  if (a.length < minDays || b.length < minDays) return null;
  return { with: average(a.map((e) => e.mood)), without: average(b.map((e) => e.mood)), withDays: a.length, withoutDays: b.length };
}

/** A sentence for a clear difference (0.3 of a mood point or more), else null. */
export function describeMoodLink(activity: string, c: MoodComparison | null): string | null {
  if (!c) return null;
  const diff = c.with - c.without;
  if (Math.abs(diff) < 0.3) return null;
  return (
    `Your mood tends to be ${diff > 0 ? "higher" : "lower"} on days you ${activity}: ${c.with} out of 5 across ${c.withDays} days, ` +
    `against ${c.without} across ${c.withoutDays} other days. That is a pattern, not proof of cause.`
  );
}

/** Look across habits, workouts, focus and the journal. */
export async function computePatterns(today: ISODate, d: PersonalOSDB = defaultDb): Promise<string[]> {
  const [entries, checks, workouts, sessions] = await Promise.all([
    d.journal.toArray(),
    d.habitChecks.toArray(),
    d.workouts.toArray(),
    d.focusSessions.toArray(),
  ]);
  const minutesByDay = new Map<ISODate, number>();
  for (const s of sessions) minutesByDay.set(s.date, (minutesByDay.get(s.date) ?? 0) + s.minutes);

  const candidates: [string, Set<ISODate>][] = [
    ["tick off a habit", new Set(checks.map((c) => c.date))],
    ["work out", new Set(workouts.map((w) => w.date))],
    ["do 25 minutes or more of focused work", new Set([...minutesByDay].filter(([, m]) => m >= 25).map(([date]) => date))],
  ];
  return candidates.flatMap(([activity, days]) => describeMoodLink(activity, compareMood(entries, days, today)) ?? []);
}
