import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PlusIcon } from "@/app/icons";
import { formatDay, formatMonth, monthKey, shiftMonth, todayISO } from "@/core/dates";
import type { Expense } from "@/core/db";
import { formatCents } from "@/core/money";
import { BudgetSheet } from "./BudgetSheet";
import { ExpenseSheet } from "./ExpenseSheet";
import { CATEGORY_LABEL, CATEGORY_STYLE } from "./labels";
import { expensesInMonth, getBudget } from "./repo";
import { budgetStatus, byCategory, groupByDay, recentCombos, totalCents } from "./stats";

type Sheet = { kind: "add" } | { kind: "edit"; expense: Expense } | { kind: "budget" } | null;

export function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const thisMonth = monthKey(todayISO());
  const [month, setMonth] = useState(thisMonth);
  const [sheet, setSheet] = useState<Sheet>(() => (params.get("new") === "1" ? { kind: "add" } : null));

  // "Add expense" from the home-screen icon opens the form; then tidy the address.
  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const rows = useLiveQuery(() => expensesInMonth(month), [month]);
  const budget = useLiveQuery(() => getBudget(), []);

  const total = rows ? totalCents(rows) : 0;
  const status = rows && budget ? budgetStatus(total, budget) : null;
  const days = rows ? groupByDay(rows) : [];
  const categories = rows ? byCategory(rows) : [];

  return (
    <>
      <h1 className="scoreboard text-5xl">Expenses</h1>

      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setMonth(shiftMonth(month, -1))}
          className="h-12 w-12 rounded-lg border border-control text-2xl hover:bg-surface"
        >
          &lsaquo;
        </button>
        <p className="scoreboard text-2xl" aria-live="polite">
          {formatMonth(month)}
        </p>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= thisMonth}
          onClick={() => setMonth(shiftMonth(month, 1))}
          className="h-12 w-12 rounded-lg border border-control text-2xl hover:bg-surface disabled:opacity-30"
        >
          &rsaquo;
        </button>
      </div>

      <section aria-label="Month summary" className="mt-4 rounded-xl border border-rule bg-surface p-5">
        <p className="text-base text-ink-soft">Spent</p>
        <p className="num text-4xl font-medium" aria-busy={rows === undefined}>
          {rows ? formatCents(total) : "–"}
        </p>
        <p className="mt-1 text-base text-ink-soft">
          {rows ? `${rows.length} ${rows.length === 1 ? "expense" : "expenses"}` : " "}
        </p>

        <div className="tear mt-4 pt-4">
          {status ? (
            <>
              <div aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-canvas">
                <div
                  className={`h-full rounded-full ${status.over ? "bg-accent" : "bg-primary"}`}
                  style={{ width: `${status.percent}%` }}
                />
              </div>
              <p className="mt-2 text-base">
                {status.over ? (
                  <strong className="text-accent">Over budget by {formatCents(-status.leftCents)}</strong>
                ) : (
                  <>
                    <strong className="num">{formatCents(status.leftCents)}</strong> left of{" "}
                    <span className="num">{formatCents(status.budgetCents)}</span>
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setSheet({ kind: "budget" })}
                className="mt-2 h-12 rounded-lg px-1 text-base text-ink-soft underline underline-offset-4"
              >
                Change budget
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSheet({ kind: "budget" })}
              className="h-12 rounded-lg border border-control px-4 text-base font-medium hover:bg-canvas"
            >
              Set a monthly budget
            </button>
          )}
        </div>
      </section>

      <section aria-label="Expenses" className="mt-6">
        <h2 className="scoreboard text-3xl">Receipt</h2>
        {rows && rows.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-control px-5 py-10 text-center">
            <p className="scoreboard text-2xl">Nothing spent in {formatMonth(month)}</p>
            <p className="mt-1 text-base text-ink-soft">Add an expense and it shows up here.</p>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-rule bg-surface px-4">
            {days.map((day, index) => (
              <div key={day.date} className={index === 0 ? "py-3" : "tear py-3"}>
                <div className="flex items-baseline justify-between">
                  <h3 className="scoreboard text-xl">{formatDay(day.date)}</h3>
                  <p className="num text-base text-ink-soft">{formatCents(day.cents)}</p>
                </div>
                <ul>
                  {day.items.map((expense) => (
                    <li key={expense.id}>
                      <button
                        type="button"
                        data-press="none"
                        onClick={() => setSheet({ kind: "edit", expense })}
                        className="flex min-h-14 w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-canvas"
                      >
                        <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${CATEGORY_STYLE[expense.category]}`}>
                          {CATEGORY_LABEL[expense.category]}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-base">{expense.note}</span>
                        <span className="num shrink-0 text-lg font-medium">{formatCents(expense.amountCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <section aria-label="By category" className="mt-8 mb-24">
          <h2 className="scoreboard text-3xl">By category</h2>
          <ul className="mt-3 space-y-3">
            {categories.map((row) => (
              <li key={row.category}>
                <div className="flex items-center justify-between gap-3">
                  <span className={`rounded-full px-3 py-1 text-base font-semibold ${CATEGORY_STYLE[row.category]}`}>
                    {CATEGORY_LABEL[row.category]}
                  </span>
                  <span className="num text-base">
                    {formatCents(row.cents)} <span className="text-ink-soft">&middot; {row.percent}%</span>
                  </span>
                </div>
                <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-rule">
                  <div className="h-full rounded-full bg-ink-soft" style={{ width: `${row.percent}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button
        type="button"
        onClick={() => setSheet({ kind: "add" })}
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-5 z-20 flex h-14 items-center gap-2 rounded-full bg-primary px-6 text-lg font-semibold text-on-primary shadow-xl hover:bg-primary-hover lg:bottom-8 lg:right-8"
      >
        <PlusIcon />
        Add expense
      </button>

      {sheet?.kind === "add" && (
        <ExpenseSheet combos={recentCombos(rows ?? [])} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === "edit" && (
        <ExpenseSheet key={sheet.expense.id} expense={sheet.expense} combos={[]} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === "budget" && <BudgetSheet current={budget ?? null} onClose={() => setSheet(null)} />}
    </>
  );
}
