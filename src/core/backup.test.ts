import "fake-indexeddb/auto";
import Dexie from "dexie";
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

describe("the journal in a backup", () => {
  async function seed() {
    await db.journal.add({ date: "2026-12-03", mood: 4, text: "fine", updatedAt: 5 });
  }
  it("round-trips", async () => {
    await seed();
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(JSON.stringify(await exportBackup(db))));
    expect(await other.journal.toArray()).toEqual(await db.journal.toArray());
  });
  it("a restore replaces it rather than merging", async () => {
    await seed();
    const empty = createDatabase(`test-${Math.random()}`);
    await restoreBackup(db, parseBackup(JSON.stringify(await exportBackup(empty))));
    expect(await db.journal.count()).toBe(0);
  });
  it("an older file with no journal still loads", async () => {
    const old = JSON.parse(JSON.stringify(await exportBackup(db)));
    delete old.journal;
    expect(parseBackup(JSON.stringify(old)).journal).toEqual([]);
  });
  it.each([
    ["a mood of 9", (b: any) => ((b.journal = [{ date: "2026-12-03", mood: 9, text: "", updatedAt: 1 }]), b)],
    ["a fake date", (b: any) => ((b.journal = [{ date: "2026-02-31", mood: 3, text: "", updatedAt: 1 }]), b)],
    ["an entry that is not an entry", (b: any) => ((b.journal = ["nope"]), b)],
  ])("rejects %s", async (_n, corrupt) => {
    const backup = corrupt(JSON.parse(JSON.stringify(await exportBackup(db))));
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/valid backup/);
  });
});

describe("modules that were removed from the app", () => {
  it("a backup file made while they existed still restores: expenses and the rest come back, the removed data is left out", async () => {
    const file = JSON.parse(JSON.stringify(await exportBackup(db)));
    Object.assign(file, {
      habits: [{ id: "h", name: "Read", createdAt: 1 }],
      habitChecks: [{ id: "h:2026-12-03", habitId: "h", date: "2026-12-03" }],
      tasks: [{ id: "t", title: "x", dueDate: null, priority: "normal", done: false, doneAt: null, createdAt: 1 }],
      notes: [{ id: "n", title: "t", body: "b", pinned: false, createdAt: 1, updatedAt: 1 }],
      focusSessions: [{ id: "1", date: "2026-12-03", minutes: 25, label: "", taskId: null, endedAt: 1 }],
      weights: [{ date: "2026-12-03", grams: 80000, updatedAt: 1 }],
    });
    const parsed = parseBackup(JSON.stringify(file));
    expect(Object.keys(parsed).sort()).toEqual(["app", "doseLogs", "exportedAt", "expenses", "journal", "medications", "planDays", "reminders", "sets", "settings", "subscriptions", "version", "workouts"].sort());
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parsed);
    expect(await other.expenses.count()).toBe(1);
    expect(await other.workouts.count()).toBe(1);
  });

  it("upgrading a device drops the removed tables but keeps everything else", async () => {
    // A device as it was before: the old schema (v1 to v5) holding data in old and kept tables.
    const name = `upgrade-${Math.random()}`;
    const before = new Dexie(name);
    before.version(1).stores({ expenses: "id, date, category", workouts: "id, date", sets: "id, workoutId, exercise" });
    before.version(2).stores({ settings: "key" });
    before.version(3).stores({ reminders: "id, dueAt", outbox: "++id, entityId" });
    before.version(4).stores({ habits: "id", habitChecks: "id, habitId, date", journal: "date", tasks: "id, dueDate" });
    before.version(5).stores({ notes: "id, updatedAt", focusSessions: "id, date", focusActive: "id", weights: "date" });
    await before.open();
    await before.table("expenses").add({ id: "e1", amountCents: 350, category: "food", note: "", date: "2026-12-03", createdAt: 1 });
    await before.table("journal").add({ date: "2026-12-03", mood: 4, text: "kept", updatedAt: 1 });
    await before.table("habits").add({ id: "h", name: "gone", createdAt: 1 });
    await before.table("tasks").add({ id: "t", title: "gone", dueDate: null, priority: "normal", done: false, doneAt: null, createdAt: 1 });
    before.close();

    const after = createDatabase(name); // the app's current schema
    await after.open();
    const tables = after.tables.map((t) => t.name).sort();
    expect(tables).toEqual(["doseLogs", "expenses", "journal", "medications", "outbox", "planDays", "reminders", "sets", "settings", "subscriptions", "syncMeta", "workouts"]);
    expect(await after.expenses.count()).toBe(1); // untouched
    expect((await after.journal.get("2026-12-03"))?.text).toBe("kept"); // untouched
  });
});

describe("the workout plan in a backup", () => {
  const day = { id: "p1", name: "Upper A", order: 0, exercises: [{ name: "Bench press", sets: 4, reps: 8 }] };
  it("round-trips, and a restore replaces the plan rather than merging", async () => {
    await db.planDays.add(day);
    const file = JSON.stringify(await exportBackup(db));
    const other = createDatabase(`test-${Math.random()}`);
    await other.planDays.add({ ...day, id: "old", name: "Old plan" });
    await restoreBackup(other, parseBackup(file));
    expect(await other.planDays.toArray()).toEqual([day]);
  });
  it("an older file with no plan still loads", async () => {
    const old = JSON.parse(JSON.stringify(await exportBackup(db)));
    delete old.planDays;
    expect(parseBackup(JSON.stringify(old)).planDays).toEqual([]);
  });
  it.each([
    ["a day with no exercises list", (b: any) => ((b.planDays = [{ id: "p", name: "x", order: 0 }]), b)],
    ["an exercise with 0 sets", (b: any) => ((b.planDays = [{ id: "p", name: "x", order: 0, exercises: [{ name: "a", sets: 0, reps: 5 }] }]), b)],
    ["an exercise with 500 reps", (b: any) => ((b.planDays = [{ id: "p", name: "x", order: 0, exercises: [{ name: "a", sets: 3, reps: 500 }] }]), b)],
    ["a plan day that is not an object", (b: any) => ((b.planDays = ["nope"]), b)],
  ])("rejects %s", async (_n, corrupt) => {
    const backup = corrupt(JSON.parse(JSON.stringify(await exportBackup(db))));
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/valid backup/);
  });
});

describe("subscriptions and medication in a backup", () => {
  const sub = { id: "s1", name: "Netflix", amountCents: 1299, period: "monthly" as const, anchorDate: "2026-12-05", active: true, createdAt: 1 };
  const med = { id: "m1", name: "Vitamin D", dose: "1000 IU", perDay: 1, active: true, createdAt: 1 };
  const log = { id: "m1|2026-12-05", medicationId: "m1", date: "2026-12-05", taken: 1 };

  it("round-trips through a file and replaces what was there", async () => {
    await db.subscriptions.add(sub);
    await db.medications.add(med);
    await db.doseLogs.add(log);
    const file = JSON.stringify(await exportBackup(db));
    const other = createDatabase(`test-${Math.random()}`);
    await other.subscriptions.add({ ...sub, id: "old" });
    await restoreBackup(other, parseBackup(file));
    expect(await other.subscriptions.toArray()).toEqual([sub]);
    expect(await other.medications.toArray()).toEqual([med]);
    expect(await other.doseLogs.toArray()).toEqual([log]);
  });

  it("an older file with neither still loads", async () => {
    const old: any = JSON.parse(JSON.stringify(await exportBackup(db)));
    delete old.subscriptions;
    delete old.medications;
    delete old.doseLogs;
    const parsed = parseBackup(JSON.stringify(old));
    expect([parsed.subscriptions, parsed.medications, parsed.doseLogs]).toEqual([[], [], []]);
  });

  it.each([
    ["a subscription with a zero price", (b: any) => ((b.subscriptions = [{ ...sub, amountCents: 0 }]), b)],
    ["a subscription billed 'hourly'", (b: any) => ((b.subscriptions = [{ ...sub, period: "hourly" }]), b)],
    ["a medication taken 9 times a day", (b: any) => ((b.medications = [{ ...med, perDay: 9 }]), b)],
    ["a dose log for a medication that isn't in the file", (b: any) => ((b.doseLogs = [log]), b)],
  ])("rejects %s", async (_n, mutate) => {
    const file = mutate(JSON.parse(JSON.stringify(await exportBackup(db))));
    expect(() => parseBackup(JSON.stringify(file))).toThrow(/valid backup/);
  });
});
