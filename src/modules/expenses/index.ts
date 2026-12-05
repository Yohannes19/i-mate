import { ReceiptIcon } from "@/app/icons";
import { formatCents } from "@/core/money";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { ExpensesPage } from "./ExpensesPage";
import { CATEGORY_LABEL } from "./labels";
import { ExpensesSummary } from "./Summary";
import { monthKey } from "@/core/dates";
import { registerInsight } from "../insights";
import { expensesInMonth, getBudget } from "./repo";
import { budgetStatus, byCategory, totalCents } from "./stats";

// Other modules can point at an expense (for example a reminder to claim it back).
registerLinkResolver("expenses", async (id) => {
  const expense = await db.expenses.get(id);
  if (!expense) return null;
  const note = expense.note ? ` · ${expense.note}` : "";
  return { label: `${formatCents(expense.amountCents)} · ${CATEGORY_LABEL[expense.category]}${note}`, to: "/expenses" };
});

registerInsight({
  id: "expenses",
  name: "Expenses",
  keywords: ["spend", "spent", "spending", "money", "expense", "expenses", "cost", "paid", "pay", "budget", "euro", "eur", "cash"],
  facts: async (today) => {
    const rows = await expensesInMonth(monthKey(today));
    if (rows.length === 0) return ["Nothing has been spent so far this month."];
    const total = totalCents(rows);
    const facts = [`Spent ${formatCents(total)} this month across ${rows.length} expenses.`];
    const top = byCategory(rows)[0];
    if (top) facts.push(`The biggest category is ${CATEGORY_LABEL[top.category]} at ${formatCents(top.cents)} (${top.percent}%).`);
    const budget = await getBudget();
    if (budget) {
      const s = budgetStatus(total, budget);
      facts.push(s.over ? `Over the ${formatCents(budget)} monthly budget by ${formatCents(-s.leftCents)}.` : `${formatCents(s.leftCents)} left of the ${formatCents(budget)} monthly budget.`);
    }
    return facts;
  },
});

export const expenses: AppModule = {
  id: "expenses",
  name: "Expenses",
  path: "/expenses",
  Icon: ReceiptIcon,
  Page: ExpensesPage,
  Summary: ExpensesSummary,
  tab: true,
};
