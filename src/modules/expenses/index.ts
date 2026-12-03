import { ReceiptIcon } from "@/app/icons";
import { formatCents } from "@/core/money";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { ExpensesPage } from "./ExpensesPage";
import { CATEGORY_LABEL } from "./labels";
import { ExpensesSummary } from "./Summary";

// Other modules can point at an expense (for example a reminder to claim it back).
registerLinkResolver("expenses", async (id) => {
  const expense = await db.expenses.get(id);
  if (!expense) return null;
  const note = expense.note ? ` · ${expense.note}` : "";
  return { label: `${formatCents(expense.amountCents)} · ${CATEGORY_LABEL[expense.category]}${note}`, to: "/expenses" };
});

export const expenses: AppModule = {
  id: "expenses",
  name: "Expenses",
  path: "/expenses",
  Icon: ReceiptIcon,
  Page: ExpensesPage,
  Summary: ExpensesSummary,
  quickAdd: { label: "Expense", to: "/expenses?new=1" },
};
