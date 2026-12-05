import { addDays, type ISODate } from "@/core/dates";
import type { WeightEntry } from "@/core/db";

/** Entries from the last `days` days (including today), oldest first. */
export function windowOf(entries: readonly WeightEntry[], today: ISODate, days: number): WeightEntry[] {
  const from = addDays(today, -(days - 1));
  return entries.filter((e) => e.date >= from && e.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** How much weight changed across the window: newest entry minus oldest entry in it,
 * in grams (negative = lost). Null with fewer than two entries: one point is no trend. */
export function changeOver(entries: readonly WeightEntry[], today: ISODate, days: number): number | null {
  const w = windowOf(entries, today, days);
  if (w.length < 2) return null;
  return w[w.length - 1].grams - w[0].grams;
}

/** "-0.6 kg", "+1.2 kg", "no change". Whole 100 g steps, since scales aren't more exact. */
export function formatChange(grams: number): string {
  const tenths = Math.round(grams / 100);
  if (tenths === 0) return "no change";
  const kg = (Math.abs(tenths) / 10).toFixed(1);
  return `${tenths > 0 ? "+" : "−"}${kg} kg`;
}

export interface ChartPoint {
  date: ISODate;
  grams: number;
  /** 0 = oldest day in the window, 1 = today. */
  x: number;
  /** 0 = top of the chart (heaviest), 1 = bottom (lightest). */
  y: number;
}

export function chartPoints(entries: readonly WeightEntry[], today: ISODate, days: number): ChartPoint[] {
  const w = windowOf(entries, today, days);
  if (w.length === 0) return [];
  const start = addDays(today, -(days - 1));
  const dayIndex = (d: ISODate) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000);
  const lo = Math.min(...w.map((e) => e.grams));
  const hi = Math.max(...w.map((e) => e.grams));
  const span = hi - lo || 1;
  return w.map((e) => ({
    date: e.date,
    grams: e.grams,
    x: days === 1 ? 1 : dayIndex(e.date) / (days - 1),
    y: hi === lo ? 0.5 : 1 - (e.grams - lo) / span,
  }));
}
