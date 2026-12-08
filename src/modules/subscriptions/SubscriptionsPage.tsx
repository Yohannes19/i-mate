import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { PlusIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import type { Subscription } from "@/core/db";
import { formatCents } from "@/core/money";
import { useToday } from "@/core/useToday";
import { listSubscriptions, periodWord } from "./repo";
import { daysBetween, monthlyCents, nextRenewal, renewsText, sortSubscriptions, totals } from "./stats";
import { SubscriptionSheet } from "./SubscriptionSheet";

export function SubscriptionsPage() {
  const subs = useLiveQuery(() => listSubscriptions(), []);
  const today = useToday();
  const [sheet, setSheet] = useState<{ sub?: Subscription } | null>(null);

  const sorted = subs ? sortSubscriptions(subs, today) : [];
  const t = totals(subs ?? []);

  return (
    <>
      <h1 className="scoreboard text-5xl">Subscriptions</h1>
      <p className="mt-2 text-lg text-ink-soft">What renews, and what it adds up to.</p>

      {subs && subs.length > 0 && (
        <section aria-label="Total" className="mt-6 rounded-2xl border border-rule bg-surface p-4">
          <p className="num scoreboard text-4xl">{formatCents(t.monthlyCents)} a month</p>
          <p className="num mt-1 text-base text-ink-soft">
            {formatCents(t.yearlyCents)} a year · {t.activeCount} active
          </p>
        </section>
      )}

      <button
        type="button"
        onClick={() => setSheet({})}
        className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover"
      >
        <PlusIcon />
        Add subscription
      </button>

      {subs && subs.length === 0 && (
        <p className="mt-8 text-center text-lg text-ink-soft">Nothing here yet. Add the first thing that charges you every month or year.</p>
      )}

      {sorted.length > 0 && (
        <ul aria-label="Subscriptions" className="mt-6 space-y-3">
          {sorted.map((s) => {
            const next = nextRenewal(s, today);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  data-press="none"
                  onClick={() => setSheet({ sub: s })}
                  className={`block w-full rounded-xl border border-rule bg-surface p-4 text-left hover:bg-canvas ${s.active ? "" : "opacity-70"}`}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-lg font-medium">{s.name}</span>
                    <span className="num text-lg">
                      {formatCents(s.amountCents)}
                      <span className="text-base text-ink-soft"> / {periodWord(s.period)}</span>
                    </span>
                  </span>
                  <span className="mt-1 flex items-baseline justify-between gap-3 text-base text-ink-soft">
                    <span>{s.active ? `Renews ${formatDay(next, today)}, ${renewsText(daysBetween(today, next))}` : "Paused"}</span>
                    {s.period !== "monthly" && <span className="num">{formatCents(monthlyCents(s))} / month</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {sheet && <SubscriptionSheet subscription={sheet.sub} onClose={() => setSheet(null)} />}
    </>
  );
}
