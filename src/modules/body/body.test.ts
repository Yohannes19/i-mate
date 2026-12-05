import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type WeightEntry } from "@/core/db";
import { deleteWeight, listWeights, restoreWeight, saveWeight, validateWeight } from "./repo";
import { changeOver, chartPoints, formatChange, windowOf } from "./stats";

const TODAY = "2026-12-05";
let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});
const w = (date: string, grams: number): WeightEntry => ({ date, grams, updatedAt: 1 });

describe("validation", () => {
  it("reads kilograms with a dot or a comma", () => {
    expect(validateWeight("78.4")).toBe(78400);
    expect(validateWeight("78,4")).toBe(78400);
  });
  it.each([["abc", /like 78.4/], ["", /like 78.4/], ["5", /between 20 and 400/], ["900", /between 20 and 400/]])("rejects %j", (typed, message) => {
    expect(() => validateWeight(typed)).toThrow(message);
  });
});

describe("saving", () => {
  it("one weight per day: saving again replaces it", async () => {
    await saveWeight(TODAY, "80", TODAY, 1, db);
    await saveWeight(TODAY, "79.5", TODAY, 2, db);
    expect(await db.weights.count()).toBe(1);
    expect((await db.weights.get(TODAY))?.grams).toBe(79500);
  });
  it("won't save a future day or a fake date", async () => {
    await expect(saveWeight("2026-12-06", "80", TODAY, 1, db)).rejects.toThrow(/hasn't happened/);
    await expect(saveWeight("2026-02-31", "80", TODAY, 1, db)).rejects.toThrow(/valid date/);
  });
  it("lists newest first; delete returns the entry for Undo", async () => {
    await db.weights.bulkAdd([w("2026-12-01", 80000), w("2026-12-03", 79000)]);
    expect((await listWeights(db)).map((e) => e.date)).toEqual(["2026-12-03", "2026-12-01"]);
    const gone = await deleteWeight("2026-12-03", db);
    await restoreWeight(gone!, db);
    expect(await db.weights.count()).toBe(2);
    expect(await deleteWeight("2020-01-01", db)).toBeUndefined();
  });
});

describe("trend", () => {
  const entries = [w("2026-11-01", 85000), w("2026-11-28", 80000), w("2026-12-05", 79400)];
  it("limits to the window", () => {
    expect(windowOf(entries, TODAY, 30).map((e) => e.date)).toEqual(["2026-11-28", "2026-12-05"]);
  });
  it("is newest minus oldest in the window, and null with fewer than two", () => {
    expect(changeOver(entries, TODAY, 30)).toBe(-600);
    expect(changeOver(entries, TODAY, 7)).toBeNull();
    expect(changeOver([], TODAY, 30)).toBeNull();
  });
  it("formats a change in tenths of a kilo", () => {
    expect(formatChange(-600)).toBe("−0.6 kg");
    expect(formatChange(1200)).toBe("+1.2 kg");
    expect(formatChange(40)).toBe("no change");
  });
  it("places chart points across the window, heavier = higher", () => {
    const pts = chartPoints(entries, TODAY, 30);
    expect(pts).toHaveLength(2);
    // The window is 6 Nov to 5 Dec; 28 Nov is day 22 of 0..29. Heaviest sits at the top (y = 0).
    expect(pts[0].x).toBeCloseTo(22 / 29);
    expect(pts[0].y).toBe(0);
    expect(pts[1]).toMatchObject({ x: 1, y: 1 }); // today, and the lightest, at the bottom
    expect(chartPoints([w(TODAY, 80000)], TODAY, 30)[0]).toMatchObject({ x: 1, y: 0.5 }); // one point sits mid-height
    expect(chartPoints([], TODAY, 30)).toEqual([]);
  });
});
