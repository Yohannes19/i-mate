import { addDays, type ISODate } from "@/core/dates";
import type { BillingPeriod, Subscription } from "@/core/db";

const parts = (iso: ISODate) => iso.split("-").map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, "0");
const lastDayOf = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();

/** Whole days from a to b (negative if b is earlier). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** The anchor moved forward by whole months, keeping its day of the month where the month has it
 * (an anchor on the 31st renews on the 30th in April and the 28th in February, then the 31st again). */
function addMonths(anchor: ISODate, months: number): ISODate {
  const [y, m, d] = parts(anchor);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, lastDayOf(year, month)))}`;
}

/** The first charge date on or after `today`. Worked out from the anchor each time, so nothing
 * needs saving when a renewal passes. */
export function nextRenewal(sub: Pick<Subscription, "anchorDate" | "period">, today: ISODate): ISODate {
  if (sub.anchorDate >= today) return sub.anchorDate;
  if (sub.period === "weekly") {
    const weeks = Math.ceil(daysBetween(sub.anchorDate, today) / 7);
    return addDays(sub.anchorDate, weeks * 7);
  }
  const step = sub.period === "monthly" ? 1 : 12;
  const [ay, am] = parts(sub.anchorDate);
  const [ty, tm] = parts(today);
  let n = Math.max(0, Math.floor(((ty * 12 + tm) - (ay * 12 + am)) / step) - 1);
  for (;;) {
    const candidate = addMonths(sub.anchorDate, n * step);
    if (candidate >= today) return candidate;
    n++;
  }
}

/** What it costs per month, in cents. Weekly and yearly are converted so everything can be added up. */
export function monthlyCents(sub: Pick<Subscription, "amountCents" | "period">): number {
  const factor: Record<BillingPeriod, number> = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };
  return Math.round(sub.amountCents * factor[sub.period]);
}

export function totals(subs: readonly Subscription[]): { monthlyCents: number; yearlyCents: number; activeCount: number } {
  const active = subs.filter((s) => s.active);
  const yearly = active.reduce((sum, s) => sum + s.amountCents * { weekly: 52, monthly: 12, yearly: 1 }[s.period], 0);
  return { monthlyCents: active.reduce((sum, s) => sum + monthlyCents(s), 0), yearlyCents: yearly, activeCount: active.length };
}

/** Active ones first, each group by next charge. */
export function sortSubscriptions(subs: readonly Subscription[], today: ISODate): Subscription[] {
  return [...subs].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    const byDate = nextRenewal(a, today).localeCompare(nextRenewal(b, today));
    return byDate !== 0 ? byDate : a.name.localeCompare(b.name);
  });
}

export function renewsText(days: number): string {
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}
