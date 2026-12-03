import { useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import { formatCents, parseAmountToCents } from "@/core/money";
import { setBudget } from "./repo";

export function BudgetSheet({ current, onClose }: { current: number | null; onClose: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(
    current === null ? "" : `${Math.floor(current / 100)}.${String(current % 100).padStart(2, "0")}`,
  );
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const cents = parseAmountToCents(value);
    if (cents === null) {
      setError("Enter the monthly budget like 1500 or 1500.00.");
      return;
    }
    await setBudget(cents);
    toast({ message: `Monthly budget set to ${formatCents(cents)}` });
    onClose();
  }

  async function clear() {
    await setBudget(null);
    toast({ message: "Budget removed" });
    onClose();
  }

  return (
    <Sheet title="Monthly budget" onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <p className="text-base text-ink-soft">
          One number for the whole month. You&rsquo;ll see how much is left as you spend.
        </p>
        <div>
          <label htmlFor="budget" className="text-base font-medium">
            Budget per month (€)
          </label>
          <input
            id="budget"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "budget-error" : undefined}
            className="num mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-2xl font-medium"
          />
        </div>
        {error && (
          <p id="budget-error" role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          {current !== null && (
            <button type="button" onClick={() => void clear()} className="h-14 rounded-lg border border-control px-5 text-base font-semibold">
              Remove budget
            </button>
          )}
          <button type="submit" className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            Save budget
          </button>
        </div>
      </form>
    </Sheet>
  );
}
