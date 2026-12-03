import { isISODate, monthBounds, type ISODate } from "@/core/dates";
import {
  CATEGORIES,
  db as defaultDb,
  newId,
  type Category,
  type Expense,
  type PersonalOSDB,
} from "@/core/db";

export interface ExpenseInput {
  amountCents: number;
  category: Category;
  note: string;
  date: ISODate;
}

export const NOTE_MAX = 80;
const BUDGET_KEY = "monthlyBudgetCents";

/** Check everything BEFORE writing, and say what is wrong in words a person can
 * act on. Returns a clean copy (trimmed note), or throws. */
export function validateExpense(input: ExpenseInput): ExpenseInput {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1) {
    throw new Error("Enter an amount greater than zero.");
  }
  if (!(CATEGORIES as readonly string[]).includes(input.category)) {
    throw new Error("Choose a category.");
  }
  if (!isISODate(input.date)) throw new Error("Choose a valid date.");
  const note = input.note.trim().replace(/\s+/g, " ");
  if (note.length > NOTE_MAX) throw new Error(`Keep the note under ${NOTE_MAX} characters.`);
  return { ...input, note };
}

export async function addExpense(input: ExpenseInput, db: PersonalOSDB = defaultDb): Promise<Expense> {
  const clean = validateExpense(input);
  const expense: Expense = { id: newId(), createdAt: Date.now(), ...clean };
  await db.expenses.add(expense);
  return expense;
}

export async function updateExpense(
  id: string,
  input: ExpenseInput,
  db: PersonalOSDB = defaultDb,
): Promise<void> {
  const clean = validateExpense(input);
  const updated = await db.expenses.update(id, clean);
  if (updated === 0) throw new Error("That expense no longer exists.");
}

/** Returns what was deleted, so the caller can offer Undo. */
export async function deleteExpense(
  id: string,
  db: PersonalOSDB = defaultDb,
): Promise<Expense | undefined> {
  const existing = await db.expenses.get(id);
  if (existing) await db.expenses.delete(id);
  return existing;
}

export async function restoreExpense(expense: Expense, db: PersonalOSDB = defaultDb): Promise<void> {
  await db.expenses.put(expense);
}

/** Every expense dated within a month ("2026-12"), newest first. */
export async function expensesInMonth(
  month: string,
  db: PersonalOSDB = defaultDb,
): Promise<Expense[]> {
  const { from, to } = monthBounds(month);
  const rows = await db.expenses.where("date").between(from, to, true, true).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

export async function getBudget(db: PersonalOSDB = defaultDb): Promise<number | null> {
  const row = await db.settings.get(BUDGET_KEY);
  return typeof row?.value === "number" ? row.value : null;
}

/** null clears the budget. */
export async function setBudget(cents: number | null, db: PersonalOSDB = defaultDb): Promise<void> {
  if (cents === null) {
    await db.settings.delete(BUDGET_KEY);
    return;
  }
  if (!Number.isSafeInteger(cents) || cents < 1) throw new Error("Enter a budget greater than zero.");
  await db.settings.put({ key: BUDGET_KEY, value: cents });
}
