import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type Task } from "@/core/db";
import { addTask, clearDone, deleteTask, dueLabel, groupTasks, restoreMany, restoreTask, setDone, updateTask, validateTask } from "./repo";

const TODAY = "2026-12-03";
let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});
const input = (over = {}) => ({ title: "Buy milk", dueDate: null, priority: "normal" as const, ...over });
const t = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, dueDate: null, priority: "normal", done: false, doneAt: null, createdAt: 1, ...over,
});

describe("validation", () => {
  it("cleans the title", () => {
    expect(validateTask(input({ title: "  Buy   milk " })).title).toBe("Buy milk");
  });
  it.each([
    ["no title", { title: "  " }, /title/],
    ["a long title", { title: "x".repeat(121) }, /under 120/],
    ["a fake due date", { dueDate: "2026-02-31" }, /due date/],
    ["a bad priority", { priority: "urgent" as never }, /priority/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateTask(input(over))).toThrow(message);
  });
});

describe("changing tasks", () => {
  it("adds, edits and completes", async () => {
    const task = await addTask(input({ dueDate: TODAY }), 10, db);
    expect(task).toMatchObject({ done: false, doneAt: null, createdAt: 10 });
    await updateTask(task.id, input({ title: "Buy oat milk", priority: "high" }), db);
    expect(await db.tasks.get(task.id)).toMatchObject({ title: "Buy oat milk", priority: "high", dueDate: null });
    await setDone(task.id, true, 99, db);
    expect(await db.tasks.get(task.id)).toMatchObject({ done: true, doneAt: 99 });
    await setDone(task.id, false, 100, db);
    expect(await db.tasks.get(task.id)).toMatchObject({ done: false, doneAt: null });
    await expect(updateTask("nope", input(), db)).rejects.toThrow(/no longer/);
  });
  it("delete returns the task for Undo", async () => {
    const task = await addTask(input(), 1, db);
    const gone = await deleteTask(task.id, db);
    expect(await db.tasks.count()).toBe(0);
    await restoreTask(gone!, db);
    expect(await db.tasks.get(task.id)).toEqual(task);
    expect(await deleteTask("nope", db)).toBeUndefined();
  });
  it("clears finished tasks only, and they can all come back", async () => {
    await db.tasks.bulkAdd([t("a"), t("b", { done: true, doneAt: 1 }), t("c", { done: true, doneAt: 2 })]);
    const cleared = await clearDone(db);
    expect(cleared.map((x) => x.id).sort()).toEqual(["b", "c"]);
    expect((await db.tasks.toArray()).map((x) => x.id)).toEqual(["a"]);
    await restoreMany(cleared, db);
    expect(await db.tasks.count()).toBe(3);
  });
});

describe("grouping", () => {
  it("sorts into overdue, today, upcoming, someday and done", () => {
    const g = groupTasks(
      [
        t("someday"),
        t("later", { dueDate: "2026-12-10" }),
        t("tomorrow", { dueDate: "2026-12-04" }),
        t("today", { dueDate: TODAY }),
        t("late", { dueDate: "2026-12-01" }),
        t("old-done", { done: true, doneAt: 5 }),
        t("new-done", { done: true, doneAt: 9 }),
      ],
      TODAY,
    );
    expect(g.overdue.map((x) => x.id)).toEqual(["late"]);
    expect(g.today.map((x) => x.id)).toEqual(["today"]);
    expect(g.upcoming.map((x) => x.id)).toEqual(["tomorrow", "later"]);
    expect(g.someday.map((x) => x.id)).toEqual(["someday"]);
    expect(g.done.map((x) => x.id)).toEqual(["new-done", "old-done"]);
  });
  it("puts high priority first, then the earlier date, then the older task", () => {
    const g = groupTasks(
      [
        t("normal-early", { dueDate: "2026-12-03" }),
        t("high-late", { dueDate: "2026-12-03", priority: "high", createdAt: 5 }),
        t("normal-early-older", { dueDate: "2026-12-03", createdAt: 0 }),
      ],
      TODAY,
    );
    expect(g.today.map((x) => x.id)).toEqual(["high-late", "normal-early-older", "normal-early"]);
  });
  it("labels due dates", () => {
    expect(dueLabel(TODAY, TODAY)).toBe("Due today");
    expect(dueLabel("2026-12-04", TODAY)).toBe("Due tomorrow");
    expect(dueLabel("2026-12-02", TODAY)).toBe("1 day late");
    expect(dueLabel("2026-11-30", TODAY)).toBe("3 days late");
    expect(dueLabel("2026-12-12", TODAY)).toBe("Due Sat 12 Dec");
  });
});
