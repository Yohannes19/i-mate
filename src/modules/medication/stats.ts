import { addDays, toISODate, type ISODate } from "@/core/dates";
import type { DoseLog, Medication } from "@/core/db";

/** The day a medication was added, in the local calendar. Nothing is expected before it. */
const startedOn = (m: Medication): ISODate => toISODate(new Date(m.createdAt));

/** Doses taken today for each medication id. */
export function takenToday(logs: readonly DoseLog[], today: ISODate): Map<string, number> {
  return new Map(logs.filter((l) => l.date === today).map((l) => [l.medicationId, l.taken]));
}

export interface Adherence {
  /** Doses that were expected over the period (active medications, from the day each was added). */
  expected: number;
  taken: number;
  /** Whole percent, or null when nothing was expected. */
  percent: number | null;
}

/** How many of the expected doses were taken over the last `days` days, today included.
 * Today counts too, so it reads low in the morning: that is honest, not a bug. */
export function adherence(meds: readonly Medication[], logs: readonly DoseLog[], today: ISODate, days: number): Adherence {
  const from = addDays(today, -(days - 1));
  let expected = 0;
  let taken = 0;
  const byKey = new Map(logs.map((l) => [`${l.medicationId}|${l.date}`, l.taken]));
  for (const m of meds.filter((x) => x.active)) {
    const start = startedOn(m);
    for (let i = 0; i < days; i++) {
      const day = addDays(from, i);
      if (day < start) continue;
      expected += m.perDay;
      taken += Math.min(m.perDay, byKey.get(`${m.id}|${day}`) ?? 0);
    }
  }
  return { expected, taken, percent: expected === 0 ? null : Math.round((taken / expected) * 100) };
}

/** What is still to take today, across active medications. */
export function dosesLeftToday(meds: readonly Medication[], logs: readonly DoseLog[], today: ISODate): number {
  const t = takenToday(logs, today);
  return meds.filter((m) => m.active).reduce((n, m) => n + Math.max(0, m.perDay - (t.get(m.id) ?? 0)), 0);
}
