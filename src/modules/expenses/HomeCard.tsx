import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { monthKey, todayISO } from "@/core/dates";
import { formatCents } from "@/core/money";
import { expensesInMonth, getBudget } from "./repo";
import { budgetStatus, totalCents } from "./stats";

export function ExpensesHomeCard() {
  const rows = useLiveQuery(() => expensesInMonth(monthKey(todayISO())), []);
  const budget = useLiveQuery(() => getBudget(), []);
  const total = rows ? totalCents(rows) : 0;
  const status = rows && budget ? budgetStatus(total, budget) : null;

  return (
    <Link to="/expenses" className="block rounded-xl border border-rule bg-surface p-5 hover:bg-canvas">
      <h2 className="scoreboard text-2xl">Spent this month</h2>
      <p className="num mt-1 text-3xl font-medium">{rows ? formatCents(total) : "–"}</p>
      <p className="mt-1 text-base text-ink-soft">
        {status
          ? status.over
            ? `Over budget by ${formatCents(-status.leftCents)}`
            : `${formatCents(status.leftCents)} left of ${formatCents(status.budgetCents)}`
          : rows && rows.length === 0
            ? "Nothing logged yet. Tap to add your first."
            : "No budget set"}
      </p>
    </Link>
  );
}
