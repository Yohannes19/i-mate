import type { Reminder } from "@/core/db";
import { addDays, type ISODate } from "@/core/dates";
import { instantToWall, wallToInstant, type Repeat, type WallTime } from "@/core/zoned";

/** Pure helpers for showing and entering reminder times. Everything takes the time
 * zone and "now" as arguments, so results never depend on the machine running them. */

const pad = (n: number) => String(n).padStart(2, "0");

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** The calendar day an instant falls on, in a time zone. */
export function dayKey(ms: number, timeZone: string): ISODate {
  const w = instantToWall(ms, timeZone);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

export function timeOfDay(ms: number, timeZone: string): string {
  const w = instantToWall(ms, timeZone);
  return `${pad(w.hour)}:${pad(w.minute)}`;
}

/** "Today 18:30", "Tomorrow 09:00", "Sat 5 Dec 09:00". */
export function formatWhen(ms: number, now: number, timeZone: string): string {
  const day = dayKey(ms, timeZone);
  const today = dayKey(now, timeZone);
  const time = timeOfDay(ms, timeZone);
  if (day === today) return `Today ${time}`;
  if (day === addDays(today, 1)) return `Tomorrow ${time}`;
  if (day === addDays(today, -1)) return `Yesterday ${time}`;
  const label = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  }).format(new Date(ms));
  return `${label} ${time}`;
}

export const REPEAT_LABEL: Record<Repeat, string> = {
  none: "Doesn't repeat",
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
};

/** What <input type="datetime-local"> holds: "2026-12-03T18:30" (wall clock, no zone). */
export function instantToLocalInput(ms: number, timeZone: string): string {
  const w = instantToWall(ms, timeZone);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/** The reverse. Returns null for anything that isn't a real date and time. */
export function localInputToInstant(value: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const wall: WallTime = { year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5] };
  if (wall.month < 1 || wall.month > 12 || wall.day < 1 || wall.hour > 23 || wall.minute > 59) return null;
  const instant = wallToInstant(wall, timeZone);
  // Reject "31 February": the instant would read back as a different date.
  const back = instantToWall(instant, timeZone);
  const gap = wall.hour !== back.hour || wall.minute !== back.minute; // a DST gap shifts the hour: fine
  if (back.year !== wall.year || back.month !== wall.month || back.day !== wall.day) return gap ? instant : null;
  return instant;
}

export interface QuickTime {
  label: string;
  at: number;
}

/** One-tap choices for "when?". */
export function quickTimes(now: number, timeZone: string): QuickTime[] {
  const today = dayKey(now, timeZone);
  const at = (day: ISODate, hour: number) => {
    const [year, month, d] = day.split("-").map(Number);
    return wallToInstant({ year, month, day: d, hour, minute: 0 }, timeZone);
  };
  const evening = at(today, 20);
  return [
    { label: "In 1 hour", at: Math.ceil((now + 3600_000) / 60_000) * 60_000 },
    // If it's already past 20:00, "this evening" means tomorrow's.
    { label: evening > now ? "This evening" : "Tomorrow evening", at: evening > now ? evening : at(addDays(today, 1), 20) },
    { label: "Tomorrow morning", at: at(addDays(today, 1), 9) },
  ];
}

export interface Groups {
  /** One-off reminders whose time passed and that you haven't dealt with. */
  earlier: Reminder[];
  today: Reminder[];
  tomorrow: Reminder[];
  later: Reminder[];
  done: Reminder[];
}

/** Sort reminders into the sections of the screen. */
export function groupReminders(reminders: readonly Reminder[], now: number, timeZone: string): Groups {
  const groups: Groups = { earlier: [], today: [], tomorrow: [], later: [], done: [] };
  const today = dayKey(now, timeZone);
  const tomorrow = addDays(today, 1);
  for (const r of [...reminders].sort((a, b) => a.dueAt - b.dueAt)) {
    if (r.done) groups.done.unshift(r); // most recently due first
    else if (r.dueAt <= now) groups.earlier.push(r);
    else {
      const day = dayKey(r.dueAt, timeZone);
      if (day === today) groups.today.push(r);
      else if (day === tomorrow) groups.tomorrow.push(r);
      else groups.later.push(r);
    }
  }
  return groups;
}
