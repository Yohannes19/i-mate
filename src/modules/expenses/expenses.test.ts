import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type Expense, type PersonalOSDB } from "@/core/db";
import {
  addExpense,
  deleteExpense,
  expensesInMonth,
  getBudget,
  restoreExpense,
  setBudget,
  updateExpense,
  validateExpense,
} from "./repo";
import { budgetStatus, byCategory, groupByDay, recentCombos, totalCents } from "./stats";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

const input = (over: Partial<Parameters<typeof addExpense>[0]> = {}) => ({
  amountCents: 350,
  category: "food" as const,
  note: "coffee",
  date: "2026-12-03",
  ...over,
});

function expense(id: string, over: Partial<Expense> = {}): Expense {
  return { id, amountCents: 100, category: "food", note: "", date: "2026-12-03", createdAt: 1, ...over };
}

describe("validateExpense", () => {
  it("cleans the note", () => {
    expect(validateExpense(input({ note: "  flat   white  " })).note).toBe("flat white");
  });
  it.each([
    ["zero", { amountCents: 0 }, /greater than zero/],
    ["a fraction of a cent", { amountCents: 3.5 }, /greater than zero/],
    ["a negative amount", { amountCents: -1 }, /greater than zero/],
    ["an unknown category", { category: "crypto" as never }, /category/],
    ["an impossible date", { date: "2026-02-31" }, /date/],
    ["a very long note", { note: "x".repeat(81) }, /note/],
  ])("rejects %s", (_name, over, message) => {
    expect(() => validateExpense(input(over))).toThrow(message);
  });
});

describe("expense storage", () => {
  it("adds, updates and deletes", async () => {
    const saved = await addExpense(input(), db);
    expect(await db.expenses.count()).toBe(1);

    await updateExpense(saved.id, input({ amountCents: 420, note: "latte" }), db);
    expect(await db.expenses.get(saved.id)).toMatchObject({ amountCents: 420, note: "latte" });

    const removed = await deleteExpense(saved.id, db);
    expect(removed?.id).toBe(saved.id);
    expect(await db.expenses.count()).toBe(0);
  });

  it("restores a deleted expense exactly, so Undo is lossless", async () => {
    const saved = await addExpense(input(), db);
    const removed = await deleteExpense(saved.id, db);
    await restoreExpense(removed!, db);
    expect(await db.expenses.get(saved.id)).toEqual(saved);
  });

  it("refuses to save invalid data, and saves nothing", async () => {
    await expect(addExpense(input({ amountCents: 0 }), db)).rejects.toThrow();
    expect(await db.expenses.count()).toBe(0);
  });

  it("will not update an expense that is gone", async () => {
    await expect(updateExpense("nope", input(), db)).rejects.toThrow(/no longer exists/);
  });

  it("deleting something that is already gone is harmless", async () => {
    expect(await deleteExpense("nope", db)).toBeUndefined();
  });

  it("lists a month, including its first and last day and nothing outside it", async () => {
    await addExpense(input({ date: "2026-11-30" }), db);
    await addExpense(input({ date: "2026-12-01" }), db);
    await addExpense(input({ date: "2026-12-31" }), db);
    await addExpense(input({ date: "2027-01-01" }), db);
    const dates = (await expensesInMonth("2026-12", db)).map((e) => e.date);
    expect(dates).toEqual(["2026-12-31", "2026-12-01"]);
  });
});

describe("budget", () => {
  it("starts unset, then stores and clears", async () => {
    expect(await getBudget(db)).toBeNull();
    await setBudget(150000, db);
    expect(await getBudget(db)).toBe(150000);
    await setBudget(null, db);
    expect(await getBudget(db)).toBeNull();
  });
  it("refuses zero or fractions of a cent", async () => {
    await expect(setBudget(0, db)).rejects.toThrow();
    await expect(setBudget(10.5, db)).rejects.toThrow();
  });
});

describe("stats", () => {
  const rows = [
    expense("a", { amountCents: 1000, category: "food", date: "2026-12-03", createdAt: 3, note: "lunch" }),
    expense("b", { amountCents: 250, category: "food", date: "2026-12-03", createdAt: 5, note: "coffee" }),
    expense("c", { amountCents: 4000, category: "bills", date: "2026-12-01", createdAt: 1, note: "phone" }),
  ];

  it("totals whole cents exactly", () => {
    expect(totalCents(rows)).toBe(5250);
    expect(totalCents([])).toBe(0);
  });

  it("breaks spending down by category, biggest first, leaving out empty ones", () => {
    const result = byCategory(rows);
    expect(result.map((r) => [r.category, r.cents, r.count])).toEqual([
      ["bills", 4000, 1],
      ["food", 1250, 2],
    ]);
    expect(result[0].percent + result[1].percent).toBeGreaterThanOrEqual(99);
    expect(byCategory([])).toEqual([]);
  });

  it("groups by day, newest day first and newest entry first within a day", () => {
    const groups = groupByDay(rows);
    expect(groups.map((g) => [g.date, g.cents, g.items.map((i) => i.id)])).toEqual([
      ["2026-12-03", 1250, ["b", "a"]],
      ["2026-12-01", 4000, ["c"]],
    ]);
  });

  it("reports budget status, with the bar clamped but the numbers honest", () => {
    expect(budgetStatus(5250, 10000)).toMatchObject({ leftCents: 4750, over: false, percent: 53 });
    expect(budgetStatus(12000, 10000)).toMatchObject({ leftCents: -2000, over: true, percent: 100 });
    expect(budgetStatus(10000, 10000)).toMatchObject({ leftCents: 0, over: false, percent: 100 });
  });

  it("suggests recent distinct purchases, skipping notes that are blank", () => {
    const more = [
      ...rows,
      expense("d", { category: "food", note: "Coffee", createdAt: 9 }), // same as "coffee"
      expense("e", { category: "transport", note: "", createdAt: 10 }),
    ];
    expect(recentCombos(more)).toEqual([
      { category: "food", note: "Coffee" },
      { category: "food", note: "lunch" },
      { category: "bills", note: "phone" },
    ]);
    expect(recentCombos(more, 1)).toHaveLength(1);
  });
});
