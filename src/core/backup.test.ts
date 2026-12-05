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

describe("habits, journal and tasks in a backup", () => {
  async function seed() {
    await db.habits.add({ id: "h1", name: "Read", createdAt: 1 });
    await db.habitChecks.add({ id: "h1:2026-12-03", habitId: "h1", date: "2026-12-03" });
    await db.journal.add({ date: "2026-12-03", mood: 4, text: "fine", updatedAt: 5 });
    await db.tasks.add({ id: "t1", title: "Milk", dueDate: null, priority: "high", done: false, doneAt: null, createdAt: 2 });
  }

  it("round-trips all of them", async () => {
    await seed();
    const text = JSON.stringify(await exportBackup(db));
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(text));
    expect(await other.habits.toArray()).toEqual(await db.habits.toArray());
    expect(await other.habitChecks.toArray()).toEqual(await db.habitChecks.toArray());
    expect(await other.journal.toArray()).toEqual(await db.journal.toArray());
    expect(await other.tasks.toArray()).toEqual(await db.tasks.toArray());
  });

  it("a restore replaces them rather than merging", async () => {
    await seed();
    const empty = createDatabase(`test-${Math.random()}`);
    const text = JSON.stringify(await exportBackup(empty));
    await restoreBackup(db, parseBackup(text));
    expect(await db.habits.count()).toBe(0);
    expect(await db.tasks.count()).toBe(0);
    expect(await db.journal.count()).toBe(0);
  });

  it("accepts an older file that has none of them", async () => {
    const old = JSON.parse(JSON.stringify(await exportBackup(db)));
    for (const k of ["habits", "habitChecks", "journal", "tasks"]) delete old[k];
    expect(parseBackup(JSON.stringify(old)).habits).toEqual([]);
  });

  it.each([
    ["a habit check for a habit that isn't in the file", (b: any) => ((b.habitChecks = [{ id: "x:2026-12-03", habitId: "x", date: "2026-12-03" }]), b)],
    ["a habit check whose id doesn't match", (b: any) => ((b.habits = [{ id: "h", name: "R", createdAt: 1 }]), (b.habitChecks = [{ id: "bad", habitId: "h", date: "2026-12-03" }]), b)],
    ["a mood of 9", (b: any) => ((b.journal = [{ date: "2026-12-03", mood: 9, text: "", updatedAt: 1 }]), b)],
    ["a fake journal date", (b: any) => ((b.journal = [{ date: "2026-02-31", mood: 3, text: "", updatedAt: 1 }]), b)],
    ["a task with a bad priority", (b: any) => ((b.tasks = [{ id: "t", title: "x", dueDate: null, priority: "urgent", done: false, doneAt: null, createdAt: 1 }]), b)],
    ["a task that is not a task", (b: any) => ((b.tasks = ["nope"]), b)],
  ])("rejects %s", async (_name, corrupt) => {
    const backup = corrupt(JSON.parse(JSON.stringify(await exportBackup(db))));
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/valid backup/);
  });
});

describe("notes, focus sessions and weights in a backup", () => {
  async function seed() {
    await db.notes.add({ id: "n1", title: "T", body: "B", pinned: true, createdAt: 1, updatedAt: 2 });
    await db.focusSessions.add({ id: "1000", date: "2026-12-03", minutes: 25, label: "Report", taskId: null, endedAt: 5 });
    await db.weights.add({ date: "2026-12-03", grams: 78400, updatedAt: 3 });
  }
  it("round-trips all three", async () => {
    await seed();
    const other = createDatabase(`test-${Math.random()}`);
    await restoreBackup(other, parseBackup(JSON.stringify(await exportBackup(db))));
    expect(await other.notes.toArray()).toEqual(await db.notes.toArray());
    expect(await other.focusSessions.toArray()).toEqual(await db.focusSessions.toArray());
    expect(await other.weights.toArray()).toEqual(await db.weights.toArray());
  });
  it("a restore also clears a running focus timer (its reminder is gone too)", async () => {
    await db.focusActive.put({ id: "active", startedAt: 1, endsAt: 2, minutes: 25, label: "", taskId: null, reminderId: "r" });
    await restoreBackup(db, parseBackup(JSON.stringify(await exportBackup(createDatabase(`test-${Math.random()}`)))));
    expect(await db.focusActive.count()).toBe(0);
  });
  it("a running timer is never part of a backup", async () => {
    await db.focusActive.put({ id: "active", startedAt: 1, endsAt: 2, minutes: 25, label: "", taskId: null, reminderId: "r" });
    expect(JSON.stringify(await exportBackup(db))).not.toContain("focusActive");
  });
  it.each([
    ["a note with no body field", (b: any) => ((b.notes = [{ id: "n", title: "t", pinned: false, createdAt: 1, updatedAt: 1 }]), b)],
    ["a 0-minute focus session", (b: any) => ((b.focusSessions = [{ id: "1", date: "2026-12-03", minutes: 0, label: "", taskId: null, endedAt: 1 }]), b)],
    ["a weight on a fake date", (b: any) => ((b.weights = [{ date: "2026-02-31", grams: 80000, updatedAt: 1 }]), b)],
    ["a weight of 0", (b: any) => ((b.weights = [{ date: "2026-12-03", grams: 0, updatedAt: 1 }]), b)],
  ])("rejects %s", async (_n, corrupt) => {
    const backup = corrupt(JSON.parse(JSON.stringify(await exportBackup(db))));
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(/valid backup/);
  });
  it("accepts an older file without them", async () => {
    const old = JSON.parse(JSON.stringify(await exportBackup(db)));
    for (const k of ["notes", "focusSessions", "weights"]) delete old[k];
    expect(parseBackup(JSON.stringify(old)).notes).toEqual([]);
  });
});
