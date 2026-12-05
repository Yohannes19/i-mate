import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { useToast } from "@/app/Toast";
import { formatDay } from "@/core/dates";
import { useToday } from "@/core/useToday";
import { formatKg } from "@/core/weight";
import { deleteWeight, listWeights, restoreWeight, saveWeight } from "./repo";
import { changeOver, chartPoints, formatChange } from "./stats";

const W = 300;
const H = 110;
const PAD = 10;

export function BodyPage() {
  const toast = useToast();
  const entries = useLiveQuery(() => listWeights(), []);
  const today = useToday();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const latest = entries?.[0];
  const change = entries ? changeOver(entries, today, 30) : null;
  const points = entries ? chartPoints(entries, today, 30) : [];
  const path = points.map((p) => `${(PAD + p.x * (W - 2 * PAD)).toFixed(1)},${(PAD + p.y * (H - 2 * PAD)).toFixed(1)}`).join(" ");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await saveWeight(today, typed, today);
      setTyped("");
      toast({ message: "Weight saved" });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <h1 className="scoreboard text-5xl">Body</h1>

      <section aria-label="Latest" className="mt-6 rounded-2xl border border-rule bg-surface p-5">
        {latest ? (
          <>
            <p className="text-base text-ink-soft">{formatDay(latest.date, today)}</p>
            <p className="num text-5xl font-medium">{formatKg(latest.grams)}</p>
            <p className="num mt-1 text-base text-ink-soft">{change === null ? "Log a second weight to see a trend." : `${formatChange(change)} in the last 30 days`}</p>
          </>
        ) : (
          <>
            <p className="scoreboard text-2xl">No weight logged yet</p>
            <p className="mt-1 text-base text-ink-soft">Weigh in below. One number a day is plenty.</p>
          </>
        )}
      </section>

      <form onSubmit={save} className="mt-4 flex items-start gap-2" noValidate>
        <div className="min-w-0 flex-1">
          <label htmlFor="weight" className="text-base font-medium">
            Today&rsquo;s weight (kg)
          </label>
          <input
            id="weight"
            inputMode="decimal"
            autoComplete="off"
            placeholder="78.4"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-describedby={error ? "weight-error" : undefined}
            aria-invalid={error ? true : undefined}
            className="num mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
        </div>
        <button type="submit" className="mt-8 h-14 shrink-0 rounded-lg bg-primary px-5 text-lg font-semibold text-on-primary hover:bg-primary-hover">
          Save weight
        </button>
      </form>
      {error && (
        <p id="weight-error" role="alert" className="mt-2 text-base text-accent">
          {error}
        </p>
      )}

      {points.length >= 2 && (
        <section aria-label="Last 30 days" className="mt-6 rounded-2xl border border-rule bg-surface p-4">
          <h2 className="scoreboard text-3xl">Last 30 days</h2>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-28 w-full" role="img" aria-label={`Weight over the last 30 days: ${formatKg(points[0].grams)} kg to ${formatKg(points[points.length - 1].grams)} kg`}>
            <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p) => (
              <circle key={p.date} cx={PAD + p.x * (W - 2 * PAD)} cy={PAD + p.y * (H - 2 * PAD)} r="3.5" fill="currentColor" />
            ))}
          </svg>
          <p className="mt-1 text-sm text-ink-soft">Higher on the chart means heavier.</p>
        </section>
      )}

      {entries && entries.length > 0 && (
        <section aria-label="History" className="mt-6">
          <h2 className="scoreboard text-3xl">History</h2>
          <ul className="mt-3 space-y-2">
            {entries.slice(0, 30).map((e) => (
              <li key={e.date} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-rule bg-surface px-4">
                <span className="num text-lg">
                  {formatDay(e.date, today)} &middot; {formatKg(e.grams)}
                </span>
                <button
                  type="button"
                  aria-label={`Delete weight for ${formatDay(e.date, today)}`}
                  onClick={async () => {
                    const gone = await deleteWeight(e.date);
                    if (gone) toast({ message: "Weight deleted", actionLabel: "Undo", onAction: () => restoreWeight(gone) });
                  }}
                  className="h-12 shrink-0 rounded-lg px-3 text-base underline underline-offset-4"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
