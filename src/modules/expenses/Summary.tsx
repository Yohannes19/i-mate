import { useLiveQuery } from "dexie-react-hooks";
import { monthKey, todayISO } from "@/core/dates";
import { formatCents } from "@/core/money";
import { expensesInMonth, getBudget } from "./repo";
import { budgetStatus, totalCents } from "./stats";

export function ExpensesSummary() {
  const rows = useLiveQuery(() => expensesInMonth(monthKey(todayISO())), []);
  const budget = useLiveQuery(() => getBudget(), []);
  const total = rows ? totalCents(rows) : 0;
  const status = rows && budget ? budgetStatus(total, budget) : null;

  return (
    <>
      <p className="num mt-1 text-2xl font-medium">{rows ? formatCents(total) : "–"}</p>
      <p className="mt-1 text-base text-ink-soft">
        {status
          ? status.over
            ? `Over budget by ${formatCents(-status.leftCents)}`
            : `${formatCents(status.leftCents)} left of ${formatCents(status.budgetCents)}`
          : rows && rows.length === 0
            ? "Nothing logged yet"
            : "This month"}
      </p>
    </>
  );
}
