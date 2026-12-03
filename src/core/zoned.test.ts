import { describe, expect, it } from "vitest";
import {
  daysInMonth,
  instantToWall,
  isValidTimeZone,
  nextOccurrence,
  wallToInstant,
  type WallTime,
} from "./zoned";

const BERLIN = "Europe/Berlin";
const NY = "America/New_York";
const wall = (year: number, month: number, day: number, hour: number, minute = 0): WallTime => ({
  year, month, day, hour, minute,
});
const iso = (ms: number) => new Date(ms).toISOString();

describe("wall clock <-> instant", () => {
  it("converts both ways in winter and summer (Berlin is +1 / +2)", () => {
    expect(iso(wallToInstant(wall(2026, 1, 15, 8), BERLIN))).toBe("2026-01-15T07:00:00.000Z");
    expect(iso(wallToInstant(wall(2026, 7, 15, 8), BERLIN))).toBe("2026-07-15T06:00:00.000Z");
    expect(instantToWall(Date.parse("2026-07-15T06:00:00Z"), BERLIN)).toEqual(wall(2026, 7, 15, 8));
  });

  it("works for a zone behind UTC", () => {
    expect(iso(wallToInstant(wall(2026, 1, 15, 8), NY))).toBe("2026-01-15T13:00:00.000Z");
  });

  it("round-trips ordinary times", () => {
    for (const w of [wall(2026, 2, 28, 23, 59), wall(2026, 12, 31, 0, 0), wall(2028, 2, 29, 12, 30)]) {
      expect(instantToWall(wallToInstant(w, BERLIN), BERLIN)).toEqual(w);
    }
  });

  it("a time that does not exist (spring forward) fires just after the gap, not never", () => {
    // Berlin 2026-03-29: clocks jump 02:00 -> 03:00, so 02:30 does not exist.
    expect(iso(wallToInstant(wall(2026, 3, 29, 2, 30), BERLIN))).toBe("2026-03-29T01:30:00.000Z"); // = 03:30 local
    expect(instantToWall(wallToInstant(wall(2026, 3, 29, 2, 30), BERLIN), BERLIN).hour).toBe(3);
  });

  it("a time that happens twice (fall back) uses the first one", () => {
    // Berlin 2026-10-25: 03:00 -> 02:00, so 02:30 happens twice. First is still summer time.
    expect(iso(wallToInstant(wall(2026, 10, 25, 2, 30), BERLIN))).toBe("2026-10-25T00:30:00.000Z");
  });

  it("validates time zone names", () => {
    expect(isValidTimeZone("Europe/Berlin")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });

  it("knows month lengths, leap years included", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe("nextOccurrence", () => {
  const at = (w: WallTime, tz = BERLIN) => wallToInstant(w, tz);

  it("does not repeat when set to none", () => {
    expect(nextOccurrence(at(wall(2026, 12, 3, 8)), "none", BERLIN, 0)).toBeNull();
  });

  it("daily keeps the same wall-clock time across a clock change", () => {
    // Saturday 28 March 08:00 (winter, +1) -> Sunday 29 March 08:00 (summer, +2).
    const next = nextOccurrence(at(wall(2026, 3, 28, 8)), "daily", BERLIN, 0)!;
    expect(instantToWall(next, BERLIN)).toEqual(wall(2026, 3, 29, 8));
    expect(iso(next)).toBe("2026-03-29T06:00:00.000Z"); // only 23 hours later in real time
  });

  it("daily after the autumn change is 25 hours later in real time", () => {
    const next = nextOccurrence(at(wall(2026, 10, 24, 8)), "daily", BERLIN, 0)!;
    expect(instantToWall(next, BERLIN)).toEqual(wall(2026, 10, 25, 8));
    expect(next - at(wall(2026, 10, 24, 8))).toBe(25 * 3600_000);
  });

  it("weekly lands on the same weekday and time", () => {
    const start = at(wall(2026, 12, 3, 18, 30)); // a Thursday
    const next = nextOccurrence(start, "weekly", BERLIN, 0)!;
    expect(instantToWall(next, BERLIN)).toEqual(wall(2026, 12, 10, 18, 30));
  });

  it("monthly on the 31st clamps in short months, then returns to the 31st", () => {
    const jan31 = at(wall(2026, 1, 31, 9));
    const feb = nextOccurrence(jan31, "monthly", BERLIN, 0, 31)!;
    expect(instantToWall(feb, BERLIN)).toEqual(wall(2026, 2, 28, 9));
    const mar = nextOccurrence(feb, "monthly", BERLIN, 0, 31)!; // anchor kept: not the 28th
    expect(instantToWall(mar, BERLIN)).toEqual(wall(2026, 3, 31, 9));
    const apr = nextOccurrence(mar, "monthly", BERLIN, 0, 31)!;
    expect(instantToWall(apr, BERLIN)).toEqual(wall(2026, 4, 30, 9));
  });

  it("monthly rolls over the year and respects leap years", () => {
    expect(instantToWall(nextOccurrence(at(wall(2026, 12, 15, 9)), "monthly", BERLIN, 0)!, BERLIN)).toEqual(
      wall(2027, 1, 15, 9),
    );
    expect(instantToWall(nextOccurrence(at(wall(2028, 1, 31, 9)), "monthly", BERLIN, 0, 31)!, BERLIN)).toEqual(
      wall(2028, 2, 29, 9),
    );
  });

  it("skips missed repeats and returns the next one in the FUTURE (no burst)", () => {
    const start = at(wall(2026, 12, 1, 8));
    const now = at(wall(2026, 12, 6, 12)); // five days later: five occurrences missed
    const next = nextOccurrence(start, "daily", BERLIN, now)!;
    expect(instantToWall(next, BERLIN)).toEqual(wall(2026, 12, 7, 8));
  });

  it("is always strictly after `after`", () => {
    const start = at(wall(2026, 12, 3, 8));
    const next = nextOccurrence(start, "daily", BERLIN, start)!;
    expect(next).toBeGreaterThan(start);
  });

  it("is time-zone aware: the same instant repeats at different wall times elsewhere", () => {
    const start = at(wall(2026, 12, 3, 8), NY);
    const next = nextOccurrence(start, "daily", NY, 0)!;
    expect(instantToWall(next, NY)).toEqual(wall(2026, 12, 4, 8));
  });
});
