import { useEffect, useId, useRef, useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import { todayISO } from "@/core/dates";
import type { BillingPeriod, Subscription } from "@/core/db";
import { formatCents, parseAmountToCents } from "@/core/money";
import { addSubscription, deleteSubscription, NAME_MAX, PERIODS, restoreSubscription, setActive, updateSubscription, validateSubscription } from "./repo";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

const centsToField = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** Add a subscription, or edit/pause/delete one (pass `subscription`). */
export function SubscriptionSheet({ subscription, onClose }: { subscription?: Subscription; onClose: () => void }) {
  const toast = useToast();
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(subscription?.name ?? "");
  const [amount, setAmount] = useState(subscription ? centsToField(subscription.amountCents) : "");
  const [period, setPeriod] = useState<BillingPeriod>(subscription?.period ?? "monthly");
  const [date, setDate] = useState(subscription?.anchorDate ?? todayISO());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = parseAmountToCents(amount);
    try {
      // Check the fields in the order they appear, so the first problem on the form is the one reported.
      validateSubscription({ name, amountCents: parsed ?? 1, period, anchorDate: date });
      if (parsed === null) throw new Error("Enter the price like 9.99.");
      const amountCents = parsed;
      const input = { name, amountCents, period, anchorDate: date };
      if (subscription) await updateSubscription(subscription.id, input);
      else await addSubscription(input);
      toast({ message: `${subscription ? "Updated" : "Added"} ${name.trim()} · ${formatCents(amountCents)}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    if (!subscription) return;
    const removed = await deleteSubscription(subscription.id);
    onClose();
    if (removed) toast({ message: `Deleted ${removed.name}`, actionLabel: "Undo", onAction: () => restoreSubscription(removed) });
  }

  async function toggle() {
    if (!subscription) return;
    await setActive(subscription.id, !subscription.active);
    toast({ message: subscription.active ? `Paused ${subscription.name}` : `Resumed ${subscription.name}` });
    onClose();
  }

  return (
    <Sheet title={subscription ? "Edit subscription" : "Add subscription"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor={`${id}-name`} className="text-base font-medium">
            Name
          </label>
          <input ref={nameRef} id={`${id}-name`} value={name} maxLength={NAME_MAX} autoComplete="off" placeholder="Netflix" onChange={(e) => setName(e.target.value)} className={FIELD} />
        </div>

        <div>
          <label htmlFor={`${id}-amount`} className="text-base font-medium">
            Price each time (€)
          </label>
          <input id={`${id}-amount`} inputMode="decimal" autoComplete="off" placeholder="9.99" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${FIELD} num text-2xl font-medium`} />
        </div>

        <fieldset>
          <legend className="text-base font-medium">How often</legend>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {PERIODS.map((p) => (
              <label
                key={p.value}
                className={`flex h-12 cursor-pointer items-center justify-center rounded-lg px-2 text-base font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                  period === p.value ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
                }`}
              >
                <input type="radio" name={`${id}-period`} value={p.value} checked={period === p.value} onChange={() => setPeriod(p.value)} className="sr-only" />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}-date`} className="text-base font-medium">
            A charge date
          </label>
          <input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-describedby={`${id}-date-hint`} className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg" />
          <p id={`${id}-date-hint`} className="mt-1 text-sm text-ink-soft">
            The last or next time it charged. The next ones are worked out from it.
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}

        <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
          {subscription ? "Save changes" : "Save subscription"}
        </button>
        {subscription && (
          <div className="flex gap-3">
            <button type="button" onClick={() => void toggle()} className="h-14 flex-1 rounded-lg border border-control text-base font-semibold hover:bg-canvas">
              {subscription.active ? "Pause" : "Resume"}
            </button>
            <button type="button" onClick={() => void remove()} className="h-14 flex-1 rounded-lg border border-accent text-base font-semibold text-accent">
              Delete
            </button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
