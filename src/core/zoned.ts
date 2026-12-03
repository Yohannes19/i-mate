/** Time-zone-correct date math, with no library.
 *
 * A reminder "every day at 08:00" means 08:00 on the WALL CLOCK where you live. When
 * the clocks change, 08:00 is a different instant (an hour earlier or later in UTC).
 * So repeats are computed on wall-clock time in the person's time zone, never by
 * adding 24 hours to an instant.
 *
 * Pure functions, shared by the app and the server (the server computes the next
 * time a repeating reminder fires). */

export type Repeat = "none" | "daily" | "weekly" | "monthly";

export interface WallTime {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock reading of an instant in a time zone. */
export function instantToWall(ms: number, timeZone: string): WallTime {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(new Date(ms))
      .map((p) => [p.type, Number(p.value)]),
  );
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute };
}

/** How far the zone is ahead of UTC at an instant, in ms (Berlin in winter: +1 h). */
function offsetAt(ms: number, timeZone: string): number {
  const w = instantToWall(ms, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  return asUtc - Math.floor(ms / 60_000) * 60_000;
}

/** The instant at which the wall clock in `timeZone` reads `wall`.
 *
 * Two awkward cases, handled on purpose:
 * - A time that does not exist (clocks spring forward past it): use the first
 *   moment after the gap, so a 02:30 reminder fires at 03:30 instead of never.
 * - A time that happens twice (clocks fall back): use the first one. */
export function wallToInstant(wall: WallTime, timeZone: string): number {
  const naive = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  // Try both offsets that could apply around that moment; keep the matching one.
  const before = offsetAt(naive - 24 * 3600_000, timeZone);
  const after = offsetAt(naive + 24 * 3600_000, timeZone);
  const candidates = [...new Set([before, after])]
    .map((offset) => naive - offset)
    .filter((instant) => {
      const back = instantToWall(instant, timeZone);
      return (
        back.year === wall.year &&
        back.month === wall.month &&
        back.day === wall.day &&
        back.hour === wall.hour &&
        back.minute === wall.minute
      );
    })
    .sort((a, b) => a - b);
  if (candidates.length > 0) return candidates[0]; // first of two, if it happens twice
  // In the gap: the wall time never occurs. Shift forward by the size of the jump.
  return naive - Math.min(before, after);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function addDaysToWall(wall: WallTime, days: number): WallTime {
  const d = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + days));
  return { ...wall, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** The wall time one repeat step after `wall`. `anchorDay` keeps "monthly on the
 * 31st" on the 31st: it clamps to a short month's last day (28th) for that month
 * only, and goes back to the 31st the month after. */
function stepWall(wall: WallTime, repeat: Exclude<Repeat, "none">, anchorDay: number): WallTime {
  if (repeat === "daily") return addDaysToWall(wall, 1);
  if (repeat === "weekly") return addDaysToWall(wall, 7);
  const { year, month } = addMonths(wall.year, wall.month, 1);
  return { ...wall, year, month, day: Math.min(anchorDay, daysInMonth(year, month)) };
}

const MAX_STEPS = 1000; // a guard: never loop forever on bad data

/** When a reminder should fire next, strictly after `after`; null if it does not
 * repeat. If several repeats were missed (the server was down for a week), this
 * jumps straight to the next one that is still in the future instead of firing a
 * burst of stale ones. */
export function nextOccurrence(
  dueAt: number,
  repeat: Repeat,
  timeZone: string,
  after: number,
  anchorDay?: number,
): number | null {
  if (repeat === "none") return null;
  let wall = instantToWall(dueAt, timeZone);
  const anchor = anchorDay ?? wall.day;
  for (let i = 0; i < MAX_STEPS; i++) {
    wall = stepWall(wall, repeat, anchor);
    const instant = wallToInstant(wall, timeZone);
    if (instant > after) return instant;
  }
  return null;
}
