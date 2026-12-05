/** Dates are plain "YYYY-MM-DD" strings in the person's LOCAL calendar.
 *
 * Not `toISOString()`: that is UTC, so at 00:30 in Berlin it still says
 * "yesterday" and an expense logged just after midnight lands on the wrong day.
 * (A bug of exactly this kind showed up in testing the restaurant app.) */

export type ISODate = string;

const pad = (n: number) => String(n).padStart(2, "0");

export function toISODate(date: Date): ISODate {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

/** Midday local time: far from midnight, so adding days never skips or repeats a
 * date across a daylight-saving change. */
function parse(iso: ISODate): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(iso: ISODate, days: number): ISODate {
  const date = parse(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toISODate(parse(value)) === value; // rejects 2026-02-31
}

/** "2026-12-03" -> "2026-12" */
export function monthKey(iso: ISODate): string {
  return iso.slice(0, 7);
}

export function monthBounds(key: string): { from: ISODate; to: ISODate } {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${key}-01`, to: `${key}-${pad(last)}` };
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const date = new Date(y, m - 1 + delta, 1, 12);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function formatMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(
    new Date(y, m - 1, 1, 12),
  );
}

/** "Today", "Yesterday", or "Wed 3 Dec". */
export function formatDay(iso: ISODate, today: ISODate = todayISO()): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parse(iso));
}

/** The last `count` days, oldest first, ending today. */
export function lastDays(today: ISODate, count: number): ISODate[] {
  return Array.from({ length: count }, (_, i) => addDays(today, i - (count - 1)));
}
