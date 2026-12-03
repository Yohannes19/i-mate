import { CATEGORIES, type Category, type Expense } from "@/core/db";
import type { ISODate } from "@/core/dates";
import { sumCents } from "@/core/money";

/** Pure functions over a list of expenses: no database, easy to test. */

export const totalCents = (expenses: readonly Expense[]) => sumCents(expenses.map((e) => e.amountCents));

export interface CategoryTotal {
  category: Category;
  cents: number;
  count: number;
  /** Share of the total, 0-100, rounded: for a bar, never for money. */
  percent: number;
}

/** Spending per category, biggest first. Categories with nothing are left out. */
export function byCategory(expenses: readonly Expense[]): CategoryTotal[] {
  const total = totalCents(expenses);
  return CATEGORIES.map((category) => {
    const rows = expenses.filter((e) => e.category === category);
    const cents = totalCents(rows);
    return {
      category,
      cents,
      count: rows.length,
      percent: total === 0 ? 0 : Math.round((cents / total) * 100),
    };
  })
    .filter((row) => row.count > 0)
    .sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category));
}

export interface DayGroup {
  date: ISODate;
  cents: number;
  items: Expense[];
}

/** Expenses grouped by day, newest day first, newest entry first within a day. */
export function groupByDay(expenses: readonly Expense[]): DayGroup[] {
  const groups = new Map<ISODate, Expense[]>();
  for (const expense of expenses) {
    groups.set(expense.date, [...(groups.get(expense.date) ?? []), expense]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => ({
      date,
      cents: totalCents(items),
      items: [...items].sort((a, b) => b.createdAt - a.createdAt),
    }));
}

export interface BudgetStatus {
  spentCents: number;
  budgetCents: number;
  /** Negative when over budget. */
  leftCents: number;
  over: boolean;
  /** 0-100 for the bar, clamped. */
  percent: number;
}

export function budgetStatus(spentCents: number, budgetCents: number): BudgetStatus {
  const leftCents = budgetCents - spentCents;
  return {
    spentCents,
    budgetCents,
    leftCents,
    over: leftCents < 0,
    percent: Math.min(100, Math.round((spentCents / budgetCents) * 100)),
  };
}

export interface Combo {
  category: Category;
  note: string;
}

/** The last few distinct (category, note) pairs, newest first, so the add form can
 * offer "same as before" for things you buy often. Entries without a note are
 * skipped: a bare category tells you nothing. */
export function recentCombos(expenses: readonly Expense[], limit = 4): Combo[] {
  const seen = new Set<string>();
  const combos: Combo[] = [];
  const newestFirst = [...expenses].sort((a, b) => b.createdAt - a.createdAt);
  for (const { category, note } of newestFirst) {
    if (!note) continue;
    const key = `${category}|${note.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    combos.push({ category, note });
    if (combos.length === limit) break;
  }
  return combos;
}
