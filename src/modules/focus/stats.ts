import type { ISODate } from "@/core/dates";
import type { FocusSession } from "@/core/db";
import { lastDays } from "../habits/stats";

export function minutesOn(sessions: readonly FocusSession[], date: ISODate): number {
  return sessions.filter((s) => s.date === date).reduce((sum, s) => sum + s.minutes, 0);
}

/** Total minutes over the last `days` days, ending today. */
export function minutesInLast(sessions: readonly FocusSession[], today: ISODate, days: number): number {
  const wanted = new Set(lastDays(today, days));
  return sessions.filter((s) => wanted.has(s.date)).reduce((sum, s) => sum + s.minutes, 0);
}

/** 25 -> "25 min", 95 -> "1 h 35 min", 120 -> "2 h". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Seconds left as "24:59"; never negative. */
export function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
