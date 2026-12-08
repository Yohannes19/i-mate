import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type Medication, type PersonalOSDB } from "@/core/db";
import { addMedication, deleteMedication, listDoseLogs, recordDose, restoreMedication, setActive, validateMedication } from "./repo";
import { adherence, dosesLeftToday } from "./stats";
import { runTool } from "../tools";
import "./tools";

const TODAY = "2026-12-08";
const at = (iso: string) => new Date(`${iso}T12:00:00`).getTime();
const med = (over: Partial<Medication> = {}): Medication => ({ id: "m", name: "Vitamin D", dose: "", perDay: 1, active: true, createdAt: at("2026-11-01"), ...over });

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

describe("validation", () => {
  it("trims, and allows an empty dose", () => {
    expect(validateMedication({ name: "  Vitamin   D ", dose: " ", perDay: 2 })).toEqual({ name: "Vitamin D", dose: "", perDay: 2 });
  });
  it.each([
    ["no name", { name: "" }, /name/],
    ["a long name", { name: "x".repeat(41) }, /under 40/],
    ["a long dose", { dose: "x".repeat(31) }, /under 30/],
    ["0 times a day", { perDay: 0 }, /times a day/],
    ["5 times a day", { perDay: 5 }, /times a day/],
    ["1.5 times a day", { perDay: 1.5 }, /times a day/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateMedication({ name: "A", dose: "", perDay: 1, ...over })).toThrow(message);
  });
});

describe("taking doses", () => {
  it("counts up to the daily amount and never past it", async () => {
    const m = await addMedication({ name: "A", dose: "", perDay: 2 }, at("2026-12-01"), db);
    expect(await recordDose(m, TODAY, 1, db)).toBe(1);
    expect(await recordDose(m, TODAY, 1, db)).toBe(2);
    expect(await recordDose(m, TODAY, 1, db)).toBe(2);
    expect(await db.doseLogs.count()).toBe(1);
  });
  it("taking one back removes the log at zero and never goes negative", async () => {
    const m = await addMedication({ name: "A", dose: "", perDay: 1 }, 1, db);
    await recordDose(m, TODAY, 1, db);
    expect(await recordDose(m, TODAY, -1, db)).toBe(0);
    expect(await db.doseLogs.count()).toBe(0);
    expect(await recordDose(m, TODAY, -1, db)).toBe(0);
  });
  it("deleting a medication deletes its history, and Undo brings both back", async () => {
    const a = await addMedication({ name: "A", dose: "", perDay: 1 }, 1, db);
    const b = await addMedication({ name: "B", dose: "", perDay: 1 }, 1, db);
    await recordDose(a, TODAY, 1, db);
    await recordDose(b, TODAY, 1, db);
    const gone = await deleteMedication(a.id, db);
    expect((await db.doseLogs.toArray()).map((l) => l.medicationId)).toEqual([b.id]);
    await restoreMedication(gone!, db);
    expect(await db.doseLogs.count()).toBe(2);
    expect(await db.medications.count()).toBe(2);
    expect(await deleteMedication("nope", db)).toBeUndefined();
  });
});

describe("adherence", () => {
  const logs = (m: Medication, days: Record<string, number>) => Object.entries(days).map(([date, taken]) => ({ id: `${m.id}|${date}`, medicationId: m.id, date, taken }));
  it("is taken doses over expected doses across the window, today included", () => {
    const m = med({ perDay: 2 });
    const l = logs(m, { "2026-12-08": 2, "2026-12-07": 1, "2026-12-06": 2 });
    expect(adherence([m], l, TODAY, 3)).toEqual({ expected: 6, taken: 5, percent: 83 });
  });
  it("expects nothing before the medication was added", () => {
    const m = med({ createdAt: at("2026-12-07") });
    expect(adherence([m], [], TODAY, 7)).toEqual({ expected: 2, taken: 0, percent: 0 });
  });
  it("ignores paused medication and says null when nothing is expected", () => {
    expect(adherence([med({ active: false })], [], TODAY, 7)).toEqual({ expected: 0, taken: 0, percent: null });
    expect(adherence([], [], TODAY, 7).percent).toBeNull();
  });
  it("cannot exceed 100% even if a log somehow holds extra doses", () => {
    const m = med();
    expect(adherence([m], logs(m, { [TODAY]: 4 }), TODAY, 1).percent).toBe(100);
  });
  it("counts what is left today across active medications", () => {
    const a = med({ id: "a", perDay: 3 });
    const b = med({ id: "b", perDay: 1 });
    const c = med({ id: "c", active: false });
    expect(dosesLeftToday([a, b, c], logs(a, { [TODAY]: 1 }), TODAY)).toBe(3);
  });
});

describe("the get_medications tool", () => {
  it("reports today and adherence, and never the dose strength", async () => {
    const m = await addMedication({ name: "Vitamin D", dose: "SECRET-STRENGTH", perDay: 1 }, at("2026-12-01"), db);
    await recordDose(m, TODAY, 1, db);
    const out = await runTool("get_medications", {}, { today: TODAY, now: 0, db });
    expect(out.ok).toBe(true);
    expect(JSON.stringify(out)).not.toContain("SECRET-STRENGTH");
    expect(out).toMatchObject({ value: { active_count: 1, doses_left_today: 0, doses_taken: 1, medications: [{ name: "Vitamin D", taken_today: 1 }] } });
    await setActive(m.id, false, db);
    expect(await listDoseLogs("2026-12-01", db)).toHaveLength(1);
  });
});
