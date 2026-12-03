import { useEffect, useId, useRef, useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import { addDays, todayISO } from "@/core/dates";
import { CATEGORIES, type Category, type Expense } from "@/core/db";
import { formatCents, parseAmountToCents } from "@/core/money";
import { CATEGORY_LABEL, CATEGORY_STYLE } from "./labels";
import { addExpense, deleteExpense, NOTE_MAX, restoreExpense, updateExpense } from "./repo";
import type { Combo } from "./stats";

const FIELD =
  "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

/** Add a new expense, or edit/delete an existing one (pass `expense`). */
export function ExpenseSheet({
  expense,
  combos,
  onClose,
}: {
  expense?: Expense;
  combos: Combo[];
  onClose: () => void;
}) {
  const toast = useToast();
  const amountRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [amount, setAmount] = useState(expense ? centsToField(expense.amountCents) : "");
  const [category, setCategory] = useState<Category | null>(expense?.category ?? null);
  const [note, setNote] = useState(expense?.note ?? "");
  const [date, setDate] = useState(expense?.date ?? todayISO());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The amount is the first thing you type: start there.
  useEffect(() => {
    amountRef.current?.focus();
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const amountCents = parseAmountToCents(amount);
    if (amountCents === null) {
      setError(
        "Enter the amount like 12.50. If it has a thousands separator, write it as 1,234.56.",
      );
      amountRef.current?.focus();
      return;
    }
    if (category === null) {
      setError("Choose a category.");
      return;
    }
    setSaving(true);
    try {
      const input = { amountCents, category, note, date };
      if (expense) await updateExpense(expense.id, input);
      else await addExpense(input);
      toast({ message: `${expense ? "Updated" : "Saved"} ${formatCents(amountCents)} · ${CATEGORY_LABEL[category]}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!expense) return;
    const removed = await deleteExpense(expense.id);
    onClose();
    if (removed) {
      toast({
        message: `Deleted ${formatCents(removed.amountCents)} · ${CATEGORY_LABEL[removed.category]}`,
        actionLabel: "Undo",
        onAction: () => restoreExpense(removed),
      });
    }
  }

  const today = todayISO();
  const invalid = error !== null;

  return (
    <Sheet title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="amount" className="text-base font-medium">
            Amount (€)
          </label>
          <input
            ref={amountRef}
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="12.50"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={invalid && parseAmountToCents(amount) === null ? true : undefined}
            aria-describedby={invalid ? errorId : undefined}
            className={`${FIELD} num text-2xl font-medium`}
          />
        </div>

        <fieldset>
          <legend className="text-base font-medium">Category</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {CATEGORIES.map((c) => (
              <label
                key={c}
                className={`flex h-12 cursor-pointer items-center justify-center rounded-lg px-3 text-base font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                  CATEGORY_STYLE[c]
                } ${category === c ? "ring-4 ring-ink ring-offset-2 ring-offset-surface" : "opacity-90"}`}
              >
                <input
                  type="radio"
                  name="category"
                  value={c}
                  checked={category === c}
                  onChange={() => setCategory(c)}
                  className="sr-only"
                />
                {category === c && <span aria-hidden="true">&#10003;&nbsp;</span>}
                {CATEGORY_LABEL[c]}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="note" className="text-base font-medium">
            Note <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <input
            id="note"
            value={note}
            maxLength={NOTE_MAX}
            autoComplete="off"
            onChange={(e) => setNote(e.target.value)}
            className={FIELD}
          />
          {!expense && combos.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Same as before">
              {combos.map((combo) => (
                <button
                  key={`${combo.category}|${combo.note}`}
                  type="button"
                  onClick={() => {
                    setCategory(combo.category);
                    setNote(combo.note);
                  }}
                  className="h-12 rounded-full border border-control px-4 text-base hover:bg-canvas"
                >
                  {combo.note}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="date" className="text-base font-medium">
            Date
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="date"
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              className="h-14 min-w-0 flex-1 rounded-lg border border-control bg-surface px-4 text-lg"
            />
            <button
              type="button"
              aria-pressed={date === today}
              onClick={() => setDate(today)}
              className="h-14 rounded-lg border border-control px-4 text-base font-medium aria-pressed:bg-primary aria-pressed:text-on-primary"
            >
              Today
            </button>
            <button
              type="button"
              aria-pressed={date === addDays(today, -1)}
              onClick={() => setDate(addDays(today, -1))}
              className="h-14 rounded-lg border border-control px-4 text-base font-medium aria-pressed:bg-primary aria-pressed:text-on-primary"
            >
              Yesterday
            </button>
          </div>
        </div>

        {error && (
          <p id={errorId} role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}

        <div className="flex gap-3">
          {expense && (
            <button
              type="button"
              onClick={() => void remove()}
              className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent"
            >
              Delete
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
          >
            {expense ? "Save changes" : "Save expense"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/** 1250 -> "12.50", for editing in a text field. */
function centsToField(cents: number): string {
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}
