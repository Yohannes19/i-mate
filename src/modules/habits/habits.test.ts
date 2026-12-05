import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB } from "@/core/db";
import { addHabit, checkId, deleteHabit, listHabits, renameHabit, restoreHabit, toggleCheck } from "./repo";
import { bestStreak, currentStreak, doneInLast, lastDays } from "./stats";

const set = (...days: string[]) => new Set(days);
const TODAY = "2026-12-03";

describe("streaks", () => {
  it("counts consecutive days ending today", () => {
    expect(currentStreak(set("2026-12-01", "2026-12-02", "2026-12-03"), TODAY)).toBe(3);
  });
  it("keeps the streak alive while today is not done yet", () => {
    expect(currentStreak(set("2026-12-01", "2026-12-02"), TODAY)).toBe(2);
  });
  it("is broken by a missed day", () => {
    expect(currentStreak(set("2026-11-30", "2026-12-03"), TODAY)).toBe(1);
    expect(currentStreak(set("2026-12-01"), TODAY)).toBe(0); // yesterday was missed
    expect(currentStreak(set(), TODAY)).toBe(0);
  });
  it("counts across month and year ends", () => {
    expect(currentStreak(set("2026-12-30", "2026-12-31", "2027-01-01"), "2027-01-01")).toBe(3);
  });
  it("finds the best run ever, wherever it was", () => {
    const days = set("2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-12-02", "2026-12-03");
    expect(bestStreak(days)).toBe(4);
    expect(bestStreak(set())).toBe(0);
    expect(bestStreak(set("2026-12-03"))).toBe(1);
  });
  it("lists the last days oldest first, and counts them", () => {
    expect(lastDays(TODAY, 3)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(doneInLast(set("2026-12-01", "2026-12-03", "2026-11-01"), TODAY, 7)).toBe(2);
  });
});

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

describe("habits", () => {
  it("adds a habit with a cleaned name", async () => {
    const h = await addHabit("  Read   20 pages ", 5, db);
    expect(h.name).toBe("Read 20 pages");
  });
  it.each([["", /name/], ["x".repeat(41), /under 40/]])("rejects %j", async (name, message) => {
    await expect(addHabit(name, 5, db)).rejects.toThrow(message);
  });
  it("refuses a duplicate name, ignoring case, also when renaming", async () => {
    await addHabit("Read", 1, db);
    await expect(addHabit("read", 2, db)).rejects.toThrow(/already/);
    const b = await addHabit("Walk", 3, db);
    await expect(renameHabit(b.id, "READ", db)).rejects.toThrow(/already/);
    await renameHabit(b.id, "Walk daily", db);
    expect((await db.habits.get(b.id))?.name).toBe("Walk daily");
    await expect(renameHabit("nope", "X", db)).rejects.toThrow(/no longer/);
  });

  it("toggles a day on and off, one row per day", async () => {
    const h = await addHabit("Read", 1, db);
    expect(await toggleCheck(h.id, TODAY, TODAY, db)).toBe(true);
    expect(await db.habitChecks.count()).toBe(1);
    expect((await db.habitChecks.get(checkId(h.id, TODAY)))?.habitId).toBe(h.id);
    expect(await toggleCheck(h.id, TODAY, TODAY, db)).toBe(false);
    expect(await db.habitChecks.count()).toBe(0);
  });
  it("won't mark a future day, a bad date or a missing habit", async () => {
    const h = await addHabit("Read", 1, db);
    await expect(toggleCheck(h.id, "2026-12-04", TODAY, db)).rejects.toThrow(/hasn't happened/);
    await expect(toggleCheck(h.id, "2026-02-31", TODAY, db)).rejects.toThrow(/valid date/);
    await expect(toggleCheck("nope", TODAY, TODAY, db)).rejects.toThrow(/no longer/);
  });
  it("lists habits with their done days, oldest habit first", async () => {
    const a = await addHabit("A", 1, db);
    const b = await addHabit("B", 2, db);
    await toggleCheck(b.id, TODAY, TODAY, db);
    const list = await listHabits(db);
    expect(list.map((x) => x.habit.name)).toEqual(["A", "B"]);
    expect([...list[1].done]).toEqual([TODAY]);
    expect(list[0].habit.id).toBe(a.id);
  });
  it("deleting removes the history too, and Undo brings all of it back", async () => {
    const h = await addHabit("Read", 1, db);
    await toggleCheck(h.id, TODAY, TODAY, db);
    await toggleCheck(h.id, "2026-12-02", TODAY, db);
    const snap = await deleteHabit(h.id, db);
    expect(await db.habits.count()).toBe(0);
    expect(await db.habitChecks.count()).toBe(0);
    await restoreHabit(snap!, db);
    expect((await listHabits(db))[0].done.size).toBe(2);
    expect(await deleteHabit("nope", db)).toBeUndefined();
  });
});
