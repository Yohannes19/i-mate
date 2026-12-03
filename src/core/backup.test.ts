import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { exportBackup, parseBackup, restoreBackup } from "./backup";
import { createDatabase, type PersonalOSDB } from "./db";

let db: PersonalOSDB;

beforeEach(async () => {
  // A fresh, uniquely named database per test: nothing leaks between tests.
  db = createDatabase(`test-${Math.random()}`);
  await db.expenses.add({
    id: "e1", amountCents: 350, category: "food", note: "coffee", date: "2026-12-03", createdAt: 1,
  });
  await db.workouts.add({ id: "w1", date: "2026-12-03", name: "Push", createdAt: 2 });
  await db.sets.add({
    id: "s1", workoutId: "w1", exercise: "Bench press", reps: 8, weightGrams: 60000, createdAt: 3,
  });
});

describe("backup round trip", () => {
  it("exports everything and restores it into an empty database", async () => {
    const text = JSON.stringify(await exportBackup(db, new Date("2026-12-03T10:00:00Z")));
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(text));
    expect(await other.expenses.toArray()).toEqual(await db.expenses.toArray());
    expect(await other.workouts.toArray()).toEqual(await db.workouts.toArray());
    expect(await other.sets.toArray()).toEqual(await db.sets.toArray());
  });

  it("keeps settings such as the budget", async () => {
    await db.settings.put({ key: "monthlyBudgetCents", value: 150000 });
    const text = JSON.stringify(await exportBackup(db));
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(text));
    expect(await other.settings.get("monthlyBudgetCents")).toEqual({
      key: "monthlyBudgetCents",
      value: 150000,
    });
  });

  it("keeps reminders", async () => {
    await db.reminders.add({
      id: "r1", title: "Call mum", dueAt: 1_800_000_000_000, repeat: "weekly", anchorDay: null,
      timezone: "Europe/Berlin", done: false, link: null, createdAt: 5,
    });
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(JSON.stringify(await exportBackup(db))));
    expect((await other.reminders.toArray())[0]).toMatchObject({ id: "r1", repeat: "weekly" });
  });

  it("NEVER puts this device's pairing token in a backup, and a restore keeps it", async () => {
    await db.settings.bulkPut([
      { key: "apiToken", value: "secret-token" },
      { key: "deviceId", value: "device-1" },
      { key: "monthlyBudgetCents", value: 1000 },
    ]);
    const backup = await exportBackup(db);
    expect(JSON.stringify(backup)).not.toContain("secret-token");
    expect(backup.settings.map((x) => x.key)).toEqual(["monthlyBudgetCents"]);

    await restoreBackup(db, parseBackup(JSON.stringify(backup))); // restoring on the SAME device
    expect((await db.settings.get("apiToken"))?.value).toBe("secret-token"); // still paired
  });

  it("replaces existing data rather than merging into it", async () => {
    const backup = parseBackup(JSON.stringify(await exportBackup(db)));
    await db.expenses.add({
      id: "e2", amountCents: 100, category: "other", note: "", date: "2026-12-04", createdAt: 9,
    });
    await restoreBackup(db, backup);
    expect((await db.expenses.toArray()).map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("parseBackup refuses anything that isn't a clean backup", () => {
  const good = () => ({
    app: "personalos",
    version: 1,
    exportedAt: "2026-12-03T10:00:00.000Z",
    expenses: [
      { id: "e1", amountCents: 350, category: "food", note: "", date: "2026-12-03", createdAt: 1 },
    ],
    workouts: [{ id: "w1", date: "2026-12-03", name: "Push", createdAt: 2 }],
    sets: [
      { id: "s1", workoutId: "w1", exercise: "Squat", reps: 5, weightGrams: 100000, createdAt: 3 },
    ],
  });

  it("accepts a valid file", () => {
    expect(parseBackup(JSON.stringify(good())).expenses).toHaveLength(1);
  });

  it("accepts a file saved before settings existed", () => {
    expect(parseBackup(JSON.stringify(good())).settings).toEqual([]);
  });

  it("rejects a malformed setting", () => {
    const backup = { ...good(), settings: [{ key: "", value: 1 }] };
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/malformed/);
  });

  it.each([
    ["not JSON", "{oops"],
    ["not a backup", JSON.stringify({ hello: "world" })],
    ["a list", "[]"],
    ["a different app", JSON.stringify({ ...good(), app: "other" })],
    ["a different version", JSON.stringify({ ...good(), version: 99 })],
    ["a missing table", JSON.stringify({ ...good(), sets: undefined })],
  ])("rejects %s", (_name, text) => {
    expect(() => parseBackup(text)).toThrow(/backup/i);
  });

  it.each([
    ["a float amount", (b: ReturnType<typeof good>) => (b.expenses[0].amountCents = 3.5)],
    ["a zero amount", (b: ReturnType<typeof good>) => (b.expenses[0].amountCents = 0)],
    ["an unknown category", (b: ReturnType<typeof good>) => ((b.expenses[0] as { category: string }).category = "crypto")],
    ["an impossible date", (b: ReturnType<typeof good>) => (b.expenses[0].date = "2026-02-31")],
    ["a set with no workout", (b: ReturnType<typeof good>) => (b.sets[0].workoutId = "nope")],
    ["zero reps", (b: ReturnType<typeof good>) => (b.sets[0].reps = 0)],
    ["a negative weight", (b: ReturnType<typeof good>) => (b.sets[0].weightGrams = -1)],
  ])("rejects %s, so a corrupt file can never replace real data", (_name, mutate) => {
    const backup = good();
    mutate(backup);
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/malformed/);
  });
});
