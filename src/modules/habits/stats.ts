import { addDays, type ISODate } from "@/core/dates";

/** Streak maths. Takes the set of days a habit was done and today's date, so
 * results never depend on the clock of the machine running them. */

/** Consecutive days done, counting back from today. If today isn't done YET the
 * streak is still alive (the day isn't over), so it counts back from yesterday
 * instead of dropping to zero at breakfast. */
export function currentStreak(done: ReadonlySet<ISODate>, today: ISODate): number {
  let day = done.has(today) ? today : addDays(today, -1);
  let count = 0;
  while (done.has(day)) {
    count++;
    day = addDays(day, -1);
  }
  return count;
}

/** The longest run of consecutive days ever. */
export function bestStreak(done: ReadonlySet<ISODate>): number {
  let best = 0;
  for (const day of done) {
    if (done.has(addDays(day, -1))) continue; // not the start of a run
    let length = 1;
    for (let next = addDays(day, 1); done.has(next); next = addDays(next, 1)) length++;
    best = Math.max(best, length);
  }
  return best;
}

/** The last `count` days, oldest first, ending today. */
export function lastDays(today: ISODate, count: number): ISODate[] {
  return Array.from({ length: count }, (_, i) => addDays(today, i - (count - 1)));
}

/** How many of the last `days` days it was done, e.g. "5 of 7". */
export function doneInLast(done: ReadonlySet<ISODate>, today: ISODate, days: number): number {
  return lastDays(today, days).filter((d) => done.has(d)).length;
}
