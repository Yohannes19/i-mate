import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type FocusSession, type PersonalOSDB } from "@/core/db";
import { finishIfDue, getActive, listSessions, startFocus, stopEarly, validateFocus } from "./repo";
import { formatCountdown, formatMinutes, minutesInLast, minutesOn } from "./stats";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});
const NOW = new Date(2026, 11, 5, 10, 0, 0).getTime(); // 5 Dec 2026, 10:00 local
const MIN = 60_000;
const input = (over = {}) => ({ minutes: 25, label: "Write report", taskId: null, ...over });

describe("validation", () => {
  it("cleans the label and keeps the task", () => {
    expect(validateFocus(input({ label: "  Deep   work ", taskId: "t1" }))).toEqual({ minutes: 25, label: "Deep work", taskId: "t1" });
  });
  it.each([[0], [-5], [1.5], [241], [Number.NaN]])("rejects %s minutes", (minutes) => {
    expect(() => validateFocus(input({ minutes }))).toThrow(/between 1 and 240/);
  });
  it("rejects a long label", () => {
    expect(() => validateFocus(input({ label: "x".repeat(61) }))).toThrow(/under 60/);
  });
});

describe("a session", () => {
  it("start stores the timer and sets a reminder for the moment it ends", async () => {
    const active = await startFocus(input(), NOW, db);
    expect(active).toMatchObject({ startedAt: NOW, endsAt: NOW + 25 * MIN, minutes: 25 });
    const reminder = await db.reminders.get(active.reminderId!);
    expect(reminder).toMatchObject({ title: "Focus finished: Write report", dueAt: NOW + 25 * MIN, repeat: "none" });
    expect((await db.outbox.toArray()).map((o) => o.kind)).toEqual(["reminder.upsert"]); // queued for the server
  });
  it("only one at a time", async () => {
    await startFocus(input(), NOW, db);
    await expect(startFocus(input(), NOW + MIN, db)).rejects.toThrow(/already running/);
  });
  it("is not finished early, and is recorded in full once the time is up", async () => {
    const active = await startFocus(input(), NOW, db);
    expect(await finishIfDue(NOW + 24 * MIN, db)).toBeNull();
    expect(await getActive(db)).toBeDefined();
    const session = await finishIfDue(NOW + 90 * MIN, db); // the app was closed for a long while
    expect(session).toMatchObject({ minutes: 25, label: "Write report", endedAt: NOW + 25 * MIN, date: "2026-12-05" });
    expect(await getActive(db)).toBeUndefined();
    expect(await db.reminders.get(active.reminderId!)).toBeUndefined(); // reminder tidied away
    expect(await finishIfDue(NOW + 91 * MIN, db)).toBeNull(); // calling again records nothing more
    expect(await db.focusSessions.count()).toBe(1);
  });
  it("stopping early keeps the whole minutes done", async () => {
    await startFocus(input(), NOW, db);
    expect(await stopEarly(NOW + 10 * MIN + 40_000, db)).toBe(10);
    expect((await listSessions(db))[0]).toMatchObject({ minutes: 10 });
    expect(await getActive(db)).toBeUndefined();
    expect(await db.reminders.count()).toBe(0);
  });
  it("stopping within the first minute records nothing", async () => {
    await startFocus(input(), NOW, db);
    expect(await stopEarly(NOW + 30_000, db)).toBe(0);
    expect(await db.focusSessions.count()).toBe(0);
    expect(await getActive(db)).toBeUndefined();
  });
  it("stopping with nothing running is harmless", async () => {
    expect(await stopEarly(NOW, db)).toBe(0);
  });
});

describe("stats", () => {
  const s = (date: string, minutes: number): FocusSession => ({ id: date + minutes, date, minutes, label: "", taskId: null, endedAt: 1 });
  const sessions = [s("2026-12-05", 25), s("2026-12-05", 50), s("2026-12-01", 30), s("2026-11-20", 99)];
  it("adds up a day and a window", () => {
    expect(minutesOn(sessions, "2026-12-05")).toBe(75);
    expect(minutesInLast(sessions, "2026-12-05", 7)).toBe(105);
    expect(minutesInLast(sessions, "2026-12-05", 1)).toBe(75);
  });
  it("formats minutes and countdowns", () => {
    expect(formatMinutes(25)).toBe("25 min");
    expect(formatMinutes(95)).toBe("1 h 35 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatCountdown(25 * MIN)).toBe("25:00");
    expect(formatCountdown(59_001)).toBe("1:00");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});
